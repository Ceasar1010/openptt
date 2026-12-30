package com.openptt.app.net

import com.openptt.app.Conn
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** One WebSocket to the relay, reconnecting with backoff. TLS is handled by OkHttp (wss://). */
class RelayClient(
    private val http: OkHttpClient,
    private val url: String,
    private val token: String,
    private val onState: (Conn) -> Unit,
    private val onJson: (JSONObject) -> Unit,
    private val onAudio: (from: Int, frame: ByteArray) -> Unit,
    private val onAuthFailed: () -> Unit,
) {
    private var ws: WebSocket? = null
    @Volatile private var running = false
    private var attempt = 0
    private val timer = Executors.newSingleThreadScheduledExecutor()

    fun start() { running = true; open() }

    fun stop() {
        running = false
        ws?.close(1000, "bye"); ws = null
        timer.shutdownNow()
    }

    fun sendJson(o: JSONObject): Boolean = ws?.send(o.toString()) ?: false
    fun sendBinary(b: ByteArray): Boolean = ws?.send(b.toByteString()) ?: false

    private fun open() {
        if (!running) return
        onState(Conn.Connecting)
        ws = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                webSocket.send(JSONObject().put("type", "auth").put("token", token).toString())
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val m = JSONObject(text)
                when (m.optString("type")) {
                    "ready" -> { attempt = 0; onState(Conn.Online) }
                    "auth_failed" -> { running = false; onAuthFailed(); return }
                }
                onJson(m)
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                if (bytes.size < 6 || bytes[0].toInt() != 1) return
                val arr = bytes.toByteArray()
                val from = ((arr[1].toInt() and 0xFF) shl 24) or ((arr[2].toInt() and 0xFF) shl 16) or
                    ((arr[3].toInt() and 0xFF) shl 8) or (arr[4].toInt() and 0xFF)
                onAudio(from, arr)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = retry(code)
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = retry(0)
        })
    }

    private fun retry(code: Int) {
        ws = null
        onState(Conn.Offline)
        if (code == 4001) { running = false; onAuthFailed(); return }
        if (!running) return
        val delay = minOf(30L, 1L shl minOf(attempt++, 5))
        runCatching { timer.schedule({ open() }, delay, TimeUnit.SECONDS) }
    }
}
