package com.openptt.app.data

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class Contact(
    val id: Int,
    val handle: String,
    val displayName: String,
    val nickname: String,
    val allowDirect: Boolean,
    val blocked: Boolean,
    val mutual: Boolean,
    val canTalkDirect: Boolean,
    val online: Boolean,
) {
    val name get() = nickname.ifBlank { displayName }
}

data class ContactRequest(val id: Int, val handle: String, val displayName: String)

class ApiException(val code: String, message: String) : Exception(message)

/** REST calls to the server (login + address book). Everything real-time goes over [com.openptt.app.net.RelayClient]. */
object Api {
    val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    private val JSON = "application/json".toMediaType()

    private suspend fun call(method: String, path: String, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
        val base = Prefs.serverUrl
        require(base.isNotBlank()) { "Set the server address first" }
        val req = Request.Builder().url(base + path)
            .method(method, body?.toString()?.toRequestBody(JSON) ?: if (method == "GET" || method == "DELETE") null else "{}".toRequestBody(JSON))
            .apply { Prefs.token?.let { header("Authorization", "Bearer $it") } }
            .build()
        http.newCall(req).execute().use { res ->
            val text = res.body?.string().orEmpty()
            val json = runCatching { JSONObject(text) }.getOrElse { JSONObject() }
            if (!res.isSuccessful) throw ApiException(json.optString("error", "http_${res.code}"), json.optString("message", "Server error ${res.code}"))
            json
        }
    }

    /** Returns null when a 2FA code is still needed. */
    suspend fun login(email: String, password: String, code: String?): String? {
        val body = JSONObject().put("email", email).put("password", password).put("client", "device")
            .put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
        if (!code.isNullOrBlank()) body.put("code", code.trim())
        val res = call("POST", "/api/auth/login", body)
        if (res.optBoolean("needCode")) return null
        Prefs.myHandle = res.getJSONObject("user").getString("handle")
        return res.getString("token")
    }

    suspend fun logout() { runCatching { call("POST", "/api/auth/logout") } }

    suspend fun contacts(): Pair<List<Contact>, List<ContactRequest>> {
        val res = call("GET", "/api/contacts")
        val cs = res.getJSONArray("contacts").let { a ->
            (0 until a.length()).map { i ->
                val o = a.getJSONObject(i)
                Contact(o.getInt("id"), o.getString("handle"), o.getString("displayName"), o.optString("nickname"),
                    o.getBoolean("allowDirect"), o.getBoolean("blocked"), o.getBoolean("mutual"),
                    o.getBoolean("canTalkDirect"), o.getBoolean("online"))
            }
        }
        val rs = res.getJSONArray("requests").let { a ->
            (0 until a.length()).map { i -> a.getJSONObject(i).let { ContactRequest(it.getInt("id"), it.getString("handle"), it.getString("displayName")) } }
        }
        return cs to rs
    }

    suspend fun addContact(handle: String) { call("POST", "/api/contacts", JSONObject().put("handle", handle.trim().removePrefix("@"))) }
    suspend fun ignoreRequest(id: Int) { call("DELETE", "/api/contacts/requests/$id") }
    suspend fun removeContact(id: Int) { call("DELETE", "/api/contacts/$id") }
    suspend fun setAllowDirect(id: Int, allow: Boolean) { call("PATCH", "/api/contacts/$id", JSONObject().put("allowDirect", allow)) }
    suspend fun setBlocked(id: Int, blocked: Boolean) { call("PATCH", "/api/contacts/$id", JSONObject().put("blocked", blocked)) }
    suspend fun setDnd(on: Boolean) { call("PATCH", "/api/me", JSONObject().put("dnd", on)) }
    suspend fun me(): JSONObject = call("GET", "/api/me")
}
