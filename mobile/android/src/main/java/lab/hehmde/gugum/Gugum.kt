package lab.hehmde.gugum

import lab.hehmde.gugum.sync.PhotoSync
import lab.hehmde.sdk.Adapter
import lab.hehmde.sdk.AppScope
import lab.hehmde.sdk.WebApi
import org.json.JSONObject

object Gugum : Adapter, WebApi {
    override fun authorize(
        account: String,
        path: String,
        method: String,
        data: JSONObject,
    ): Map<String, String> {
        require(allowedOperation(path, method, data.has("filename")))
        if (!data.has("subject")) return emptyMap()
        return uploadHeaders(account, data.getString("subject"))
    }

    internal fun allowedOperation(path: String, method: String, download: Boolean) =
        (path == "/auth/me" && method == "GET" && !download) ||
            path.substringBefore('?').split('/').getOrNull(1) in setOf("collections", "users")

    internal fun uploadHeaders(account: String, subject: String): Map<String, String> {
        require(subject == account)
        return mapOf("X-Gugum-Upload-Subject" to subject)
    }

    override fun validateResponse(account: String, path: String, body: String) {
        if (path == "/auth/me") require(JSONObject(body).getString("subject") == account)
    }

    override fun attach(app: AppScope) = PhotoSync.attach(app)

    override fun detach(app: AppScope) = PhotoSync.detach()

    override fun clear(app: AppScope) = PhotoSync.clear(app)

    override fun invoke(app: AppScope, operation: String, data: JSONObject) =
        PhotoSync.invoke(app, operation, data)
}
