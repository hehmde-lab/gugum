package lab.hehmde.gugum.sync

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import androidx.work.Worker
import androidx.work.WorkerParameters
import java.io.IOException
import lab.hehmde.sdk.AppScope
import lab.hehmde.sdk.SignInRequired
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import org.json.JSONObject

class UploadWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    private val queue = PhotoDb.open(context).queue()
    private val resolver = context.contentResolver

    private fun wifi(): Boolean {
        val manager = applicationContext.getSystemService(ConnectivityManager::class.java)
        val active = manager.getNetworkCapabilities(manager.activeNetwork)
        return active?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true &&
            !active.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
    }

    override fun doWork(): Result =
        synchronized(lock) {
            val source = inputData.getString("source") ?: return Result.failure()
            val folder = queue.folder(source) ?: return Result.success()
            val app = PhotoSync.current ?: return Result.retry()
            if (app.account != folder.account) return Result.failure()
            fun pause(reason: String, retry: Boolean = false): Result {
                queue.status(source, reason)
                return if (retry) Result.retry() else Result.success()
            }
            try {
                if (folder.wifi && !wifi()) return pause("Очікуємо на Wi-Fi")
                val binding =
                    app.sync().assignments().singleOrNull {
                        it.getString("id") == folder.assignment
                    }
                if (binding == null) {
                    PhotoSync.release(app, folder)
                    return Result.success()
                }
                if (!binding.getBoolean("enabled")) return pause("Призупинено")
                val revision = binding.getLong("revision")
                val unsupported = scan(resolver, folder, queue, false)
                queue.measured(folder.source)
                for (item in queue.batch(source, System.currentTimeMillis() - 30000)) {
                    if (isStopped || PhotoSync.current?.account != folder.account)
                        return Result.retry()
                    if (folder.wifi && !wifi()) return pause("Очікуємо на Wi-Fi")
                    if (!matches(resolver, item)) {
                        queue.update(item.copy(state = "changed"))
                        continue
                    }
                    val result =
                        try {
                            upload(app, folder, revision, item)
                        } catch (e: Denied) {
                            if (e.code !in setOf(400, 413, 415)) throw e
                            queue.update(item.copy(state = "rejected"))
                            continue
                        }
                    if (result !in setOf("READY", "SUPPRESSED")) return Result.retry()
                    queue.update(item.copy(state = result))
                }
                val pending = queue.count(source)
                when {
                    pending > 0 -> pause("Очікуємо на фото", true)
                    queue.rejected(source) > 0 ->
                        pause("Деякі файли завеликі або непідтримуваного формату")
                    unsupported -> pause("Є фото непідтримуваного формату")
                    binding.isNull("lastImport") -> pause("Очікуємо на перше фото")
                    else -> pause("Очікуємо на нові фото")
                }
            } catch (_: SecurityException) {
                pause("Вибрати папку знову")
            } catch (_: SignInRequired) {
                pause("Увійдіть знову")
            } catch (e: Denied) {
                when (e.code) {
                    401 -> pause("Увійдіть знову")
                    403 -> pause("Немає доступу")
                    413,
                    507 -> pause("Недостатньо місця або завеликий файл")
                    400,
                    415 -> pause("Непідтримуваний формат")
                    else -> pause("Немає з’єднання із сервером", true)
                }
            } catch (_: IOException) {
                pause("Немає з’єднання із сервером", true)
            } catch (_: Exception) {
                pause("Не вдалося перевірити папку", true)
            }
        }

    private fun upload(app: AppScope, folder: Folder, revision: Long, item: Item): String {
        val path = "/assignments/${folder.assignment}/uploads"
        val attempt = attemptId(item.request, revision)
        val metadata =
            JSONObject()
                .put("revision", revision)
                .put("requestId", attempt)
                .put("fileName", item.name)
                .put("contentType", item.mime)
                .put("sizeBytes", item.size)
        val state = app.sync(path, "POST", metadata).getString("status")
        if (state != "PENDING") return state
        val stream =
            object : RequestBody() {
                override fun contentType() = item.mime.toMediaType()

                override fun contentLength() = item.size

                override fun isOneShot() = true

                override fun writeTo(sink: BufferedSink) {
                    check(matches(resolver, item))
                    resolver.openInputStream(Uri.parse(item.uri))!!.source().use { input ->
                        var remaining = item.size
                        while (remaining > 0) {
                            if (
                                isStopped ||
                                    PhotoSync.current?.account != folder.account ||
                                    folder.wifi && !wifi()
                            )
                                throw IOException()
                            val count = minOf(65536L, remaining)
                            sink.write(input, count)
                            remaining -= count
                        }
                    }
                }
            }
        return app.sync("$path/$attempt", "PUT", stream = stream).getString("status")
    }

    companion object {
        private val lock = Any()
    }
}
