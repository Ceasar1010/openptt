package com.openptt.app

import android.Manifest
import android.os.Build
import android.media.AudioManager
import android.os.Bundle
import android.view.KeyEvent
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.openptt.app.data.Prefs
import com.openptt.app.service.PttService
import com.openptt.app.ui.LoginScreen
import com.openptt.app.ui.MainScreen
import com.openptt.app.ui.PttTheme

class MainActivity : ComponentActivity() {
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        // Volume keys adjust talk volume, not media volume.
        volumeControlStream = AudioManager.STREAM_VOICE_CALL
        val wanted = buildList {
            add(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
        }
        permissions.launch(wanted.toTypedArray())

        setContent {
            PttTheme {
                val loggedIn by Ptt.loggedIn.collectAsStateWithLifecycle()
                LaunchedEffect(loggedIn) {
                    if (loggedIn) PttService.start(this@MainActivity) else PttService.stop(this@MainActivity)
                }
                LaunchedEffect(Unit) {
                    Ptt.events.collect { Toast.makeText(this@MainActivity, it, Toast.LENGTH_SHORT).show() }
                }
                if (loggedIn) MainScreen() else LoginScreen()
            }
        }
    }

    /** Hardware talk button: works while the app is open on screen (Settings → Talk button). */
    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val code = event.keyCode
        if (Ptt.learningKey.value) {
            if (code in RESERVED) return super.dispatchKeyEvent(event)
            if (event.action == KeyEvent.ACTION_DOWN) { Prefs.pttKey = code; Ptt.learningKey.value = false }
            return true
        }
        if (code != 0 && code == Prefs.pttKey && Ptt.loggedIn.value) {
            when (event.action) {
                KeyEvent.ACTION_DOWN -> if (event.repeatCount == 0) Ptt.hardwareKeyDown()
                KeyEvent.ACTION_UP -> Ptt.releaseTalk()
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    private companion object {
        /** Keys Android or navigation needs; never offered as talk button. */
        val RESERVED = setOf(KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_HOME, KeyEvent.KEYCODE_POWER, KeyEvent.KEYCODE_APP_SWITCH)
    }
}
