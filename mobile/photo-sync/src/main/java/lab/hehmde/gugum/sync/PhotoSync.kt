package lab.hehmde.gugum.sync

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import androidx.documentfile.provider.DocumentFile
import androidx.work.*
import java.util.UUID
import java.util.concurrent.TimeUnit
import lab.hehmde.sdk.AppScope
import org.json.JSONObject

object PhotoSync {
    @Volatile internal var current: AppScope? = null

    private data class Selection(
        val source: String,
        val uri: Uri,
        val label: String,
        var options: String? = null,
    )

    private var selected: Selection? = null
    private const val tag = "gugum.photo-sync"

    fun attach(app: AppScope) {
        app.registerWorker(tag, "gugum-photos.db")
        current = app
    }

    @Volatile private var detached = false

    fun detach() {
        detached = true
    }

    @Synchronized
    fun clear(app: AppScope) {
        current = null
        selected = null
        WorkManager.getInstance(app.context).cancelAllWorkByTag(tag)
        val queue = PhotoDb.open(app.context).queue()
        queue.folders(app.account).forEach { release(app, it) }
    }

    private fun installId(app: AppScope): String =
        app.storage.getString("installation", null)
            ?: UUID.randomUUID().toString().also {
                check(app.storage.edit().putString("installation", it).commit())
            }

    private fun schedule(app: AppScope, folder: Folder) {
        val manager = WorkManager.getInstance(app.context)
        val id = "$tag.${app.account}.${folder.assignment}"
        val limits =
            Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .setRequiresBatteryNotLow(true)
                .setRequiresStorageNotLow(true)
                .build()
        val data = workDataOf("source" to folder.source)
        manager.enqueueUniquePeriodicWork(
            id,
            ExistingPeriodicWorkPolicy.UPDATE,
            PeriodicWorkRequestBuilder<UploadWorker>(15, TimeUnit.MINUTES)
                .setConstraints(limits)
                .setInputData(data)
                .addTag(tag)
                .addTag(folder.source)
                .build(),
        )
        manager.enqueueUniqueWork(
            "$id.first",
            ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<UploadWorker>()
                .setConstraints(limits)
                .setInputData(data)
                .addTag(tag)
                .addTag(folder.source)
                .build(),
        )
    }

    internal fun release(app: AppScope, folder: Folder) {
        WorkManager.getInstance(app.context).cancelAllWorkByTag(folder.source)
        runCatching {
            app.context.contentResolver.releasePersistableUriPermission(
                Uri.parse(folder.uri),
                Intent.FLAG_GRANT_READ_URI_PERMISSION,
            )
        }
        app.trackFolder(tag, Uri.parse(folder.uri), false)
        PhotoDb.open(app.context).queue().remove(folder)
    }

    private fun pick(app: AppScope): JSONObject? {
        val uri = app.chooseFolder() ?: return null
        require(current?.account == app.account)
        val queue = PhotoDb.open(app.context).queue()
        val id = DocumentsContract.getTreeDocumentId(uri)
        require(
            queue.folders(app.account).none {
                val prior = Uri.parse(it.uri)
                prior.authority == uri.authority &&
                    overlaps(id, DocumentsContract.getTreeDocumentId(prior))
            }
        )
        val label = requireNotNull(DocumentFile.fromTreeUri(app.context, uri)?.name)
        cancel(app)
        val source = UUID.randomUUID().toString()
        selected = Selection(source, uri, label)
        return JSONObject().put("label", label).put("sourceId", source)
    }

    private fun cancel(app: AppScope) {
        val item = selected ?: return
        val pending = PhotoDb.open(app.context).queue().folder(item.source)
        if (pending != null && pending.assignment.isEmpty()) release(app, pending)
        selected = null
    }

    private fun confirm(app: AppScope, data: JSONObject) {
        val item = requireNotNull(selected)
        require(data.getString("sourceId") == item.source)
        require(data.has("albumId") xor data.has("newAlbumName"))
        require(item.options == null || item.options == data.toString())
        item.options = data.toString()
        val db = PhotoDb.open(app.context)
        val queue = db.queue()
        val resolver = app.context.contentResolver
        val installation = installId(app)
        val folder = Folder(item.source, app.account, item.uri.toString(), data.getBoolean("wifi"))
        if (queue.folder(item.source) == null) {
            try {
                app.trackFolder(tag, item.uri, true)
                resolver.takePersistableUriPermission(
                    item.uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION,
                )
                db.runInTransaction {
                    queue.add(folder)
                    scan(resolver, folder, queue, !data.getBoolean("existing"))
                }
            } catch (e: Exception) {
                release(app, folder)
                throw e
            }
        }
        app.sync(
            "/installations",
            "POST",
            JSONObject().put("id", installation).put("label", Build.MODEL),
        )
        val request =
            JSONObject()
                .put("installationId", installation)
                .put("sourceId", item.source)
                .put("label", item.label)
                .put("albumId", data.opt("albumId"))
                .put("newAlbumName", data.opt("newAlbumName"))
        val assignment = app.sync("/assignments", "POST", request)
        bind(app, folder, assignment)
        selected = null
    }

    private fun bind(app: AppScope, folder: Folder, row: JSONObject) {
        val updated =
            folder.copy(assignment = row.getString("id"), revision = row.getLong("revision"))
        PhotoDb.open(app.context).queue().update(updated)
        if (row.getBoolean("enabled")) schedule(app, updated)
        else WorkManager.getInstance(app.context).cancelAllWorkByTag(folder.source)
    }

    private fun list(app: AppScope): JSONObject {
        val remote = app.sync().put("localId", installId(app))
        val rows = remote.assignments()
        val queue = PhotoDb.open(app.context).queue()
        for (folder in queue.folders(app.account)) {
            val row =
                rows.singleOrNull {
                    it.getString("sourceId") == folder.source &&
                        it.getString("installationId") == installId(app)
                }
            if (row == null) {
                if (folder.source != selected?.source) release(app, folder)
                continue
            }
            if (folder.assignment.isEmpty() || folder.revision != row.getLong("revision"))
                bind(app, folder, row)
            row.put("status", folder.status)
            if (folder.measured) row.put("pending", queue.count(folder.source))
        }
        return remote
    }

    @Synchronized
    fun invoke(app: AppScope, op: String, data: JSONObject): Any? {
        require(current?.account == app.account)
        if (detached) {
            cancel(app)
            detached = false
        }
        when (op) {
            "sync.available" -> return true
            "sync.pick" -> return pick(app)
            "sync.cancel" -> cancel(app)
            "sync.confirm" -> confirm(app, data)
            "sync.list" -> return list(app)
            else -> {
                val id = UUID.fromString(data.getString("id"))
                when (op) {
                    "sync.toggle" ->
                        app.sync(
                            "/assignments/$id",
                            "PATCH",
                            JSONObject()
                                .put("revision", data.getLong("revision"))
                                .put("enabled", data.getBoolean("enabled")),
                        )
                    "sync.disconnect" ->
                        app.sync("/assignments/$id?revision=" + data.getLong("revision"), "DELETE")
                    "sync.removeDevice" -> {
                        app.sync("/installations/$id", "DELETE")
                        if (id.toString() == installId(app))
                            app.storage.edit().remove("installation").commit()
                    }
                    else -> error("Unknown operation")
                }
                list(app)
            }
        }
        return null
    }
}
