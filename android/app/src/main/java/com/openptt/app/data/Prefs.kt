package com.openptt.app.data

import android.content.Context
import android.content.SharedPreferences

/** Server address and the device token. Private app storage, excluded from backups. */
object Prefs {
    private lateinit var sp: SharedPreferences
    fun init(ctx: Context) { sp = ctx.getSharedPreferences("openptt", Context.MODE_PRIVATE) }

    var serverUrl: String
        get() = sp.getString("server", "") ?: ""
        set(v) = sp.edit().putString("server", v.trim().trimEnd('/')).apply()

    var token: String?
        get() = sp.getString("token", null)
        set(v) = sp.edit().putString("token", v).apply()

    var myHandle: String
        get() = sp.getString("handle", "") ?: ""
        set(v) = sp.edit().putString("handle", v).apply()

    /** Contact requests we already showed a pop-up for, so restarts don't repeat them. */
    var notifiedRequests: Set<String>
        get() = sp.getStringSet("notified_requests", emptySet()) ?: emptySet()
        set(v) = sp.edit().putStringSet("notified_requests", v).apply()

    /** Play talk through the loudspeaker (true, default) or the earpiece. Headsets always win. */
    var speakerOut: Boolean
        get() = sp.getBoolean("speaker_out", true)
        set(v) = sp.edit().putBoolean("speaker_out", v).apply()

    /** Android key code that works as the talk button while the app is open; 0 = none. */
    var pttKey: Int
        get() = sp.getInt("ptt_key", 0)
        set(v) = sp.edit().putInt("ptt_key", v).apply()
}
