package com.openptt.app.service

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.openptt.app.Ptt
import com.openptt.app.data.Api

/** Handles the Add back / Ignore buttons on a contact-request pop-up. */
class RequestActionReceiver : BroadcastReceiver() {
    companion object {
        const val ACTION_ACCEPT = "com.openptt.app.REQUEST_ACCEPT"
        const val ACTION_IGNORE = "com.openptt.app.REQUEST_IGNORE"
        const val EXTRA_ID = "id"
        const val EXTRA_HANDLE = "handle"
        fun notificationId(requestId: Int) = 1000 + requestId
    }

    override fun onReceive(ctx: Context, intent: Intent) {
        val id = intent.getIntExtra(EXTRA_ID, -1).takeIf { it >= 0 } ?: return
        val handle = intent.getStringExtra(EXTRA_HANDLE) ?: return
        ctx.getSystemService(NotificationManager::class.java).cancel(notificationId(id))
        when (intent.action) {
            ACTION_ACCEPT -> Ptt.contactAction { Api.addContact(handle) }
            ACTION_IGNORE -> Ptt.contactAction { Api.ignoreRequest(id) }
        }
    }
}
