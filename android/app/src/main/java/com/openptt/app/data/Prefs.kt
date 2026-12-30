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
}
