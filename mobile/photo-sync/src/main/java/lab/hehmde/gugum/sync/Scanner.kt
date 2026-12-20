package lab.hehmde.gugum.sync

import android.content.ContentResolver
import android.net.Uri
import android.provider.DocumentsContract as Docs
import android.provider.DocumentsContract.Document as Doc
import java.util.UUID

fun overlaps(first: String, second: String): Boolean {
    val a = first.trimEnd('/').lowercase()
    val b = second.trimEnd('/').lowercase()
    return a == b ||
        a.startsWith("$b/") ||
        b.startsWith("$a/") ||
        (a.endsWith(':') && b.startsWith(a)) ||
        (b.endsWith(':') && a.startsWith(b))
}

internal fun photoIdentity(id: String, size: Long, modified: Long) = "$id:$size:$modified"

internal fun attemptId(request: String, revision: Long) =
    UUID.nameUUIDFromBytes("$request:$revision".toByteArray()).toString()

private val columns =
    arrayOf(
        Doc.COLUMN_DOCUMENT_ID,
        Doc.COLUMN_DISPLAY_NAME,
        Doc.COLUMN_MIME_TYPE,
        Doc.COLUMN_SIZE,
        Doc.COLUMN_LAST_MODIFIED,
        Doc.COLUMN_FLAGS,
    )

internal fun scan(
    resolver: ContentResolver,
    folder: Folder,
    queue: Queue,
    baseline: Boolean,
): Boolean {
    val root = Uri.parse(folder.uri)
    val directories = ArrayDeque<String>()
    directories.add(Docs.getTreeDocumentId(root))
    val visited = hashSetOf<String>()
    var unsupported = false
    while (directories.isNotEmpty()) {
        val parent = directories.removeFirst()
        if (!visited.add(parent)) continue
        val children = Docs.buildChildDocumentsUriUsingTree(root, parent)
        val cursor =
            resolver.query(children, columns, null, null, null) ?: throw SecurityException()
        cursor.use {
            while (it.moveToNext()) {
                if (Thread.interrupted()) throw InterruptedException()
                val id = it.getString(0)
                val name = it.getString(1) ?: continue
                val mime = it.getString(2) ?: continue
                if (mime == Doc.MIME_TYPE_DIR) {
                    directories.add(id)
                    continue
                }
                if (!mime.startsWith("image/")) continue
                val size = it.getLong(3)
                val modified = it.getLong(4)
                if (
                    mime !in
                        setOf("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif")
                ) {
                    unsupported = true
                    continue
                }
                if (size <= 0 || name.startsWith(".") || it.getInt(5) and Doc.FLAG_PARTIAL != 0)
                    continue
                val uri = Docs.buildDocumentUriUsingTree(root, id)
                queue.observe(
                    Item(
                        folder.source,
                        photoIdentity(id, size, modified),
                        uri.toString(),
                        name,
                        mime,
                        size,
                        modified,
                        UUID.randomUUID().toString(),
                        System.currentTimeMillis(),
                        if (baseline) "baseline" else "pending",
                    )
                )
            }
            check(
                !it.extras.getBoolean(Docs.EXTRA_LOADING, false) &&
                    !it.extras.containsKey(Docs.EXTRA_ERROR)
            )
        }
    }
    return unsupported
}

internal fun matches(resolver: ContentResolver, item: Item): Boolean {
    val cursor =
        resolver.query(Uri.parse(item.uri), columns, null, null, null) ?: throw SecurityException()
    return cursor.use {
        it.moveToFirst() &&
            it.getLong(3) == item.size &&
            it.getLong(4) == item.modified &&
            it.getInt(5) and Doc.FLAG_PARTIAL == 0 &&
            it.getString(2) == item.mime
    }
}
