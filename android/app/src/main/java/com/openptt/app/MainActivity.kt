package com.openptt.app

import android.Manifest
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.openptt.app.service.PttService
import com.openptt.app.ui.LoginScreen
import com.openptt.app.ui.MainScreen
import com.openptt.app.ui.PttTheme

class MainActivity : ComponentActivity() {
    private val permissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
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
}
