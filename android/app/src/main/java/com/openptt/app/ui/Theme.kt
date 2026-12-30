package com.openptt.app.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val Accent = Color(0xFFFF6A3D)
val Ok = Color(0xFF3ECF8E)
val Bg = Color(0xFF0F1115)
val Panel = Color(0xFF171A21)
val Panel2 = Color(0xFF1E222B)
val Muted = Color(0xFF9AA3B2)

@Composable
fun PttTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Accent, onPrimary = Color.White, background = Bg, surface = Panel,
            surfaceVariant = Panel2, onSurfaceVariant = Muted, secondary = Ok,
        ),
        content = content,
    )
}
