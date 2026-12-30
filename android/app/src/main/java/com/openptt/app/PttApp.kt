package com.openptt.app

import android.app.Application
import com.openptt.app.data.Prefs

class PttApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Prefs.init(this)
        Ptt.init(this)
    }
}
