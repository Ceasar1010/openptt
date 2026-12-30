package com.openptt.app.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.openptt.app.Ptt
import com.openptt.app.data.Api
import com.openptt.app.data.Prefs
import kotlinx.coroutines.launch

@Composable
fun LoginScreen() {
    var server by remember { mutableStateOf(Prefs.serverUrl.ifBlank { "https://" }) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    var needCode by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val uri = LocalUriHandler.current

    fun submit() {
        error = null; busy = true
        Prefs.serverUrl = server
        scope.launch {
            runCatching { Api.login(email, password, if (needCode) code else null) }
                .onSuccess { token -> if (token == null) needCode = true else Ptt.onLoggedIn(token) }
                .onFailure { error = it.message }
            busy = false
        }
    }

    Column(
        Modifier.fillMaxSize().background(Bg).systemBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Spacer(Modifier.height(24.dp))
        Text("OpenPTT", fontSize = 32.sp, fontWeight = FontWeight.Bold, color = Accent)
        Text("Sign in with the account you created on your server's website.", color = Muted)
        OutlinedTextField(server, { server = it }, label = { Text("Server address") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(email, { email = it }, label = { Text("Email") }, singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email), modifier = Modifier.fillMaxWidth())
        OutlinedTextField(password, { password = it }, label = { Text("Password") }, singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password), modifier = Modifier.fillMaxWidth())
        if (needCode) {
            OutlinedTextField(code, { code = it.take(11) }, label = { Text("2FA code (or recovery code)") }, singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.fillMaxWidth())
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Button(onClick = ::submit, enabled = !busy && email.isNotBlank() && password.isNotBlank(),
            shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth().height(52.dp)) {
            if (busy) CircularProgressIndicator(Modifier.size(22.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
            else Text(if (needCode) "Verify & sign in" else "Continue")
        }
        TextButton(onClick = { runCatching { uri.openUri("${server.trimEnd('/')}/#/signup") } }, modifier = Modifier.align(Alignment.CenterHorizontally)) {
            Text("No account? Sign up on the website")
        }
    }
}

