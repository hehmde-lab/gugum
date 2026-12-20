package lab.hehmde.gugum.sync

import java.io.IOException
import lab.hehmde.sdk.AppScope
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

internal class Denied(val code: Int) : IOException()

internal fun AppScope.sync(
    path: String = "",
    method: String = "GET",
    data: JSONObject? = null,
    stream: RequestBody? = null,
): JSONObject {
    val body = stream ?: data?.toString()?.toRequestBody("application/json".toMediaType())
    return request("/me/sync$path", method, body).use {
        if (!it.isSuccessful) throw Denied(it.code)
        val text = it.body?.string().orEmpty()
        if (text.isEmpty()) JSONObject() else JSONObject(text)
    }
}

internal fun JSONObject.assignments(): List<JSONObject> {
    val rows = getJSONArray("assignments")
    return (0 until rows.length()).map { rows.getJSONObject(it) }
}
