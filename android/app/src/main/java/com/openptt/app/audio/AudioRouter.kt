package com.openptt.app.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.openptt.app.data.Prefs

/**
 * Chooses where talk audio plays. While audio is flowing the phone is put in voice-chat mode
 * (so echo cancellation and the voice volume apply) and output goes to a connected headset,
 * otherwise to the loudspeaker (default) or the earpiece. A few seconds after the last audio
 * the phone is returned to normal so music and other apps are unaffected.
 */
class AudioRouter(ctx: Context) {
    private companion object {
        const val IDLE_MS = 4_000L
        val HEADSETS = buildSet {
            add(AudioDeviceInfo.TYPE_WIRED_HEADSET)
            add(AudioDeviceInfo.TYPE_WIRED_HEADPHONES)
            add(AudioDeviceInfo.TYPE_USB_HEADSET)
            add(AudioDeviceInfo.TYPE_BLUETOOTH_SCO)
            if (Build.VERSION.SDK_INT >= 31) add(AudioDeviceInfo.TYPE_BLE_HEADSET)
        }
    }

    private val am = ctx.getSystemService(AudioManager::class.java)
    private val main = Handler(Looper.getMainLooper())
    @Volatile private var active = false
    @Volatile private var lastUse = 0L

    private val idleCheck = object : Runnable {
        override fun run() {
            if (SystemClock.elapsedRealtime() - lastUse >= IDLE_MS) release() else main.postDelayed(this, 1_000)
        }
    }

    /** Call whenever audio is recorded or played. Safe from any thread. */
    fun touch() {
        lastUse = SystemClock.elapsedRealtime()
        if (!active) acquire()
    }

    @Synchronized
    private fun acquire() {
        if (active) return
        active = true
        runCatching { am.mode = AudioManager.MODE_IN_COMMUNICATION }
        applyRoute()
        main.postDelayed(idleCheck, 1_000)
    }

    /** Re-applies the output choice, e.g. after the speaker setting changes. */
    @Synchronized
    fun applyRoute() {
        if (!active) return
        val speaker = Prefs.speakerOut
        runCatching {
            if (Build.VERSION.SDK_INT >= 31) {
                val devices = am.availableCommunicationDevices
                val target = devices.firstOrNull { it.type in HEADSETS }
                    ?: devices.firstOrNull {
                        it.type == if (speaker) AudioDeviceInfo.TYPE_BUILTIN_SPEAKER else AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
                    }
                if (target != null) am.setCommunicationDevice(target)
            } else {
                @Suppress("DEPRECATION")
                val headset = am.isWiredHeadsetOn || am.isBluetoothScoOn
                @Suppress("DEPRECATION")
                am.isSpeakerphoneOn = speaker && !headset
            }
        }
    }

    @Synchronized
    private fun release() {
        main.removeCallbacks(idleCheck)
        if (!active) return
        active = false
        runCatching {
            if (Build.VERSION.SDK_INT >= 31) am.clearCommunicationDevice()
            else @Suppress("DEPRECATION") { am.isSpeakerphoneOn = false }
            am.mode = AudioManager.MODE_NORMAL
        }
    }
}
