package com.openptt.app

import android.content.Context
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.util.Base64
import com.openptt.app.audio.AudioEngine
import com.openptt.app.data.Api
import com.openptt.app.data.Contact
import com.openptt.app.data.ContactRequest
import com.openptt.app.data.Prefs
import com.openptt.app.net.RelayClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject

sealed interface TalkState {
    data object Idle : TalkState
    data class Requesting(val to: Int) : TalkState
    data class Talking(val to: Int, val mode: String) : TalkState
}

data class InboxItem(
    val id: String, val from: Int, val createdAt: Long,
    val text: String? = null, val audio: ByteArray? = null, val heard: Boolean = false,
) {
    val seconds get() = (audio?.size ?: 0) / AudioEngine.RATE
}

enum class Conn { Offline, Connecting, Online }

/** App-wide state and actions. The UI observes the flows; [com.openptt.app.service.PttService] keeps it alive. */
object Ptt {
    private lateinit var app: Context
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    val audio = AudioEngine()
    private var relay: RelayClient? = null

    private val _conn = MutableStateFlow(Conn.Offline); val conn = _conn.asStateFlow()
    /** Round trip to the server in ms, measured every few seconds while online; null when unknown. */
    private val _ping = MutableStateFlow<Int?>(null); val ping = _ping.asStateFlow()
    private var pingJob: Job? = null
    private val _contacts = MutableStateFlow<List<Contact>>(emptyList()); val contacts = _contacts.asStateFlow()
    private val _requests = MutableStateFlow<List<ContactRequest>>(emptyList()); val requests = _requests.asStateFlow()
    private val _online = MutableStateFlow<Set<Int>>(emptySet()); val online = _online.asStateFlow()
    private val _talk = MutableStateFlow<TalkState>(TalkState.Idle); val talk = _talk.asStateFlow()
    private val _speaking = MutableStateFlow<Int?>(null); val speaking = _speaking.asStateFlow()
    private val _beeps = MutableStateFlow<List<Int>>(emptyList()); val beeps = _beeps.asStateFlow()
    private val _inbox = MutableStateFlow<List<InboxItem>>(emptyList()); val inbox = _inbox.asStateFlow()
    private val _events = MutableSharedFlow<String>(extraBufferCapacity = 8); val events = _events.asSharedFlow()
    private val _loggedIn = MutableStateFlow(false); val loggedIn = _loggedIn.asStateFlow()

    /** Contacts who asked us to leave a message instead: next press records a voicemail. */
    private val leaveMessageFor = mutableSetOf<Int>()
    private var releasedEarly = false

    fun init(ctx: Context) {
        audio.router = com.openptt.app.audio.AudioRouter(ctx)
        app = ctx.applicationContext
        _loggedIn.value = Prefs.token != null
    }

    fun nameOf(id: Int) = _contacts.value.firstOrNull { it.id == id }?.name ?: "Someone"
    private fun toast(msg: String) { _events.tryEmit(msg) }

    // ---------------- session ----------------

    fun onLoggedIn(token: String) {
        Prefs.token = token
        _loggedIn.value = true
    }

    fun logout() {
        scope.launch {
            Api.logout()
            disconnect()
            Prefs.token = null
            _loggedIn.value = false
            _contacts.value = emptyList(); _inbox.value = emptyList()
        }
    }

    fun connect() {
        val token = Prefs.token ?: return
        if (relay != null) return
        val wsUrl = Prefs.serverUrl.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://") + "/ws"
        relay = RelayClient(Api.http, wsUrl, token,
            onState = { s -> scope.launch { _conn.value = s; if (s == Conn.Online) startPing() else stopPing() } },
            onJson = { m -> scope.launch { handle(m) } },
            onAudio = { from, data -> if (_speaking.value == from) audio.play(data, 5, data.size - 5) },
            onAuthFailed = { scope.launch { toast("Signed out: this device was revoked"); disconnect(); Prefs.token = null; _loggedIn.value = false } },
        ).also { it.start() }
        refreshContacts()
    }

    fun disconnect() {
        stopPing()
        relay?.stop(); relay = null
        _conn.value = Conn.Offline
    }

    private fun startPing() {
        pingJob?.cancel()
        pingJob = scope.launch {
            while (true) {
                relay?.sendJson(JSONObject().put("type", "ping").put("t", SystemClock.elapsedRealtime()))
                delay(5_000)
            }
        }
    }

    private fun stopPing() { pingJob?.cancel(); pingJob = null; _ping.value = null }

    fun refreshContacts() {
        scope.launch {
            runCatching { Api.contacts() }
                .onSuccess { (c, r) -> _contacts.value = c; _requests.value = r }
                .onFailure { toast(it.message ?: "Could not load contacts") }
        }
    }

    // ---------------- actions ----------------

    /** Contact shown in the talk panel; the hardware talk button talks to them. */
    @Volatile var currentTarget: Int? = null

    /** True while Settings waits for the user to press the button they want as talk button. */
    val learningKey = MutableStateFlow(false)

    fun hardwareKeyDown() {
        val to = currentTarget ?: return toast("Pick a contact first")
        pressTalk(to)
    }

    /** Push-to-talk pressed on a contact. */
    fun pressTalk(to: Int, forceMessage: Boolean = false) {
        if (_talk.value != TalkState.Idle) return
        releasedEarly = false
        val mode = if (forceMessage || to in leaveMessageFor) "message" else "auto"
        _talk.value = TalkState.Requesting(to)
        relay?.sendJson(JSONObject().put("type", "talk_start").put("to", to).put("mode", mode))
            ?: run { _talk.value = TalkState.Idle; toast("Not connected") }
    }

    fun releaseTalk() {
        when (val t = _talk.value) {
            is TalkState.Requesting -> releasedEarly = true
            is TalkState.Talking -> {
                audio.stopRecording()
                relay?.sendJson(JSONObject().put("type", "talk_end"))
                audio.chirpEnd()
                if (t.mode == "message") leaveMessageFor.remove(t.to)
                _talk.value = TalkState.Idle
            }
            TalkState.Idle -> Unit
        }
    }

    fun beep(to: Int) { relay?.sendJson(JSONObject().put("type", "beep").put("to", to)) }

    fun answerBeep(from: Int, action: String) {
        relay?.sendJson(JSONObject().put("type", "beep_response").put("to", from).put("action", action))
        _beeps.update { it - from }
    }

    fun sendText(to: Int, body: String) {
        if (body.isBlank()) return
        relay?.sendJson(JSONObject().put("type", "text").put("to", to).put("body", body))
    }

    fun playMessage(item: InboxItem) {
        item.audio?.let { audio.play(it) }
        _inbox.update { list -> list.map { if (it.id == item.id) it.copy(heard = true) else it } }
    }

    fun deleteMessage(item: InboxItem) { _inbox.update { it.filterNot { m -> m.id == item.id } } }

    fun contactAction(block: suspend () -> Unit) {
        scope.launch { runCatching { block() }.onFailure { toast(it.message ?: "Failed") }; refreshContacts() }
    }

    // ---------------- relay events ----------------

    private fun handle(m: JSONObject) {
        when (m.optString("type")) {
            "ready" -> {
                val arr = m.optJSONArray("online")
                _online.value = (0 until (arr?.length() ?: 0)).map { arr!!.getInt(it) }.toSet()
            }
            "presence" -> _online.update { if (m.getBoolean("online")) it + m.getInt("userId") else it - m.getInt("userId") }
            "contacts_changed" -> refreshContacts()
            "pong" -> _ping.value = (SystemClock.elapsedRealtime() - m.optLong("t")).toInt().coerceAtLeast(0)

            "talk_granted" -> {
                val to = m.getInt("to"); val mode = m.getString("mode")
                _talk.value = TalkState.Talking(to, mode)
                audio.chirpStart()
                audio.startRecording { frame ->
                    val out = ByteArray(frame.size + 1); out[0] = 1
                    System.arraycopy(frame, 0, out, 1, frame.size)
                    relay?.sendBinary(out)
                }
                if (releasedEarly) releaseTalk()
            }
            "talk_denied" -> {
                val to = m.optInt("to"); _talk.value = TalkState.Idle
                toast(when (m.optString("reason")) {
                    "beeped" -> "Beeped ${nameOf(to)}. Waiting for them to answer…"
                    "offline" -> "${nameOf(to)} is unreachable right now"
                    "not_contact" -> "${nameOf(to)} hasn't added you back yet"
                    else -> "Can't talk to ${nameOf(to)}"
                })
            }
            "talk_limit" -> { toast("Time limit reached"); releaseTalk() }
            "talk_done" -> when (m.optString("status")) {
                "queued" -> toast("Message saved for ${nameOf(m.optInt("to"))} (they're offline)")
                "delivered" -> toast("Message delivered")
                "offline" -> toast("Not delivered: ${nameOf(m.optInt("to"))} is offline and this server keeps nothing")
                "too_short" -> toast("Too short. Hold the button while you speak")
            }

            "talk_start" -> { _speaking.value = m.getInt("from"); audio.chirpStart() }
            "talk_end" -> { if (_speaking.value == m.getInt("from")) _speaking.value = null; audio.chirpEnd() }

            "beep" -> {
                val from = m.getInt("from")
                _beeps.update { if (from in it) it else it + from }
                audio.ring(); vibrate()
            }
            "beep_handled" -> _beeps.update { it - m.getInt("from") }
            "beep_result" -> {
                val to = m.optInt("to")
                toast(when (m.optString("status")) {
                    "ringing" -> "Beeping ${nameOf(to)}…"
                    "dnd" -> "${nameOf(to)} is on do-not-disturb. Leave a message instead"
                    "offline" -> "${nameOf(to)} is offline. Leave a message instead"
                    else -> "${nameOf(to)} hasn't added you back yet"
                })
            }
            "beep_answer" -> {
                val from = m.getInt("from")
                when (m.getString("action")) {
                    "accept" -> { leaveMessageFor.remove(from); audio.beep(); toast("${nameOf(from)} is listening. Hold to talk") }
                    "voicemail" -> { leaveMessageFor.add(from); toast("${nameOf(from)} asked for a message. Hold to record one") }
                    else -> toast("${nameOf(from)} is busy")
                }
            }

            "voice_message" -> {
                val audioBytes = Base64.decode(m.getString("data"), Base64.DEFAULT)
                addInbox(InboxItem(m.getString("id"), m.getInt("from"), m.getLong("createdAt"), audio = audioBytes), m)
            }
            "text_message" -> addInbox(InboxItem(m.getString("id"), m.getInt("from"), m.getLong("createdAt"), text = m.getString("body")), m)
            "text_result" -> if (m.optString("status") == "offline") toast("Not delivered: they're offline")
        }
    }

    private fun addInbox(item: InboxItem, m: JSONObject) {
        _inbox.update { listOf(item) + it }
        if (!m.optBoolean("ephemeral")) relay?.sendJson(JSONObject().put("type", "ack").put("id", item.id))
        audio.beep(); vibrate()
        toast(if (item.text != null) "${nameOf(item.from)}: ${item.text}" else "Voice message from ${nameOf(item.from)}")
    }

    private fun vibrate() {
        val v = app.getSystemService(Vibrator::class.java) ?: return
        v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 120, 80, 120), -1))
    }
}
