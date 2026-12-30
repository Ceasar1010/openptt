package com.openptt.app.ui

import android.view.KeyEvent
import androidx.compose.animation.core.*
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.openptt.app.Conn
import com.openptt.app.InboxItem
import com.openptt.app.Ptt
import com.openptt.app.TalkState
import com.openptt.app.data.Api
import com.openptt.app.data.Contact
import com.openptt.app.data.Prefs
import java.text.DateFormat
import java.util.Date

private enum class Tab(val label: String) { Talk("Talk"), Inbox("Inbox"), Settings("Settings") }

@Composable
fun MainScreen() {
    var tab by rememberSaveable { mutableStateOf(Tab.Talk) }
    val inbox by Ptt.inbox.collectAsStateWithLifecycle()
    val beeps by Ptt.beeps.collectAsStateWithLifecycle()
    val unheard = inbox.count { !it.heard }

    Scaffold(
        containerColor = Bg,
        bottomBar = {
            NavigationBar(containerColor = Panel) {
                Tab.entries.forEach { t ->
                    NavigationBarItem(
                        selected = tab == t, onClick = { tab = t }, label = { Text(t.label) },
                        icon = {
                            BadgedBox(badge = { if (t == Tab.Inbox && unheard > 0) Badge { Text("$unheard") } }) {
                                Icon(when (t) { Tab.Talk -> Icons.Default.Mic; Tab.Inbox -> Icons.Default.Inbox; Tab.Settings -> Icons.Default.Settings }, null)
                            }
                        },
                    )
                }
            }
        },
    ) { pad ->
        Box(Modifier.padding(pad).fillMaxSize()) {
            when (tab) {
                Tab.Talk -> TalkScreen()
                Tab.Inbox -> InboxScreen(inbox)
                Tab.Settings -> SettingsScreen()
            }
        }
    }
    beeps.firstOrNull()?.let { BeepDialog(it) }
}

// ---------------------------------------------------------------- Talk

@Composable
private fun TalkScreen() {
    val contacts by Ptt.contacts.collectAsStateWithLifecycle()
    val requests by Ptt.requests.collectAsStateWithLifecycle()
    val online by Ptt.online.collectAsStateWithLifecycle()
    val conn by Ptt.conn.collectAsStateWithLifecycle()
    val ping by Ptt.ping.collectAsStateWithLifecycle()
    val speaking by Ptt.speaking.collectAsStateWithLifecycle()
    val talk by Ptt.talk.collectAsStateWithLifecycle()
    var selectedId by rememberSaveable { mutableStateOf<Int?>(null) }
    var options by remember { mutableStateOf<Contact?>(null) }
    var adding by remember { mutableStateOf(false) }

    val usable = contacts.filter { it.mutual && !it.blocked }
    val selected = usable.firstOrNull { it.id == selectedId } ?: usable.firstOrNull()
    LaunchedEffect(selected?.id) { Ptt.currentTarget = selected?.id }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Row(Modifier.fillMaxWidth().padding(20.dp, 16.dp, 12.dp, 8.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("OpenPTT", fontWeight = FontWeight.Bold, fontSize = 22.sp)
                // Badges move to a second line when a long handle leaves no room (never squeezed).
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    itemVerticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Dot(conn == Conn.Online)
                        Spacer(Modifier.width(6.dp))
                        Text(when (conn) { Conn.Online -> "Online as @${Prefs.myHandle}"; Conn.Connecting -> "Connecting…"; Conn.Offline -> "Offline" },
                            color = Muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (conn == Conn.Online) {
                        EncryptionBadge()
                        ping?.let { PingBadge(it) }
                    }
                }
            }
            IconButton(onClick = { adding = true }) { Icon(Icons.Default.PersonAdd, "Add contact") }
        }

        speaking?.let {
            Surface(color = Ok.copy(alpha = .15f), modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp), shape = RoundedCornerShape(12.dp)) {
                Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.AutoMirrored.Filled.VolumeUp, null, tint = Ok)
                    Spacer(Modifier.width(10.dp))
                    Text("${Ptt.nameOf(it)} is talking…", color = Ok, fontWeight = FontWeight.SemiBold)
                }
            }
        }

        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            if (requests.isNotEmpty()) {
                item { SectionLabel("Requests") }
                items(requests, key = { "r${it.id}" }) { r ->
                    Card(colors = CardDefaults.cardColors(containerColor = Panel)) {
                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            Avatar(r.displayName)
                            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                                Text(r.displayName, fontWeight = FontWeight.SemiBold)
                                Text("@${r.handle} wants to add you", color = Muted, fontSize = 13.sp)
                            }
                            TextButton(onClick = { Ptt.contactAction { Api.ignoreRequest(r.id) } }) { Text("Ignore") }
                            Button(onClick = { Ptt.contactAction { Api.addContact(r.handle) } }) { Text("Add back") }
                        }
                    }
                }
                item { SectionLabel("Contacts") }
            }
            if (contacts.isEmpty()) item {
                Text("No contacts yet. Tap the + at the top to add someone by their handle.", color = Muted,
                    modifier = Modifier.fillMaxWidth().padding(top = 40.dp), textAlign = TextAlign.Center)
            }
            items(contacts, key = { it.id }) { c ->
                ContactCard(c, online = c.id in online, selected = c.id == selected?.id,
                    onClick = { if (c.mutual && !c.blocked) selectedId = c.id }, onMore = { options = c })
            }
        }

        if (selected != null) PttPanel(selected, talk, selected.id in online)
    }

    options?.let { c -> ContactOptions(c, onDismiss = { options = null }) }
    if (adding) AddContactDialog(onDismiss = { adding = false })
}

@Composable
private fun ContactCard(c: Contact, online: Boolean, selected: Boolean, onClick: () -> Unit, onMore: () -> Unit) {
    Card(
        onClick = onClick,
        colors = CardDefaults.cardColors(containerColor = if (selected) Panel2 else Panel),
        border = if (selected) BorderStroke(1.5.dp, Accent) else null,
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box { Avatar(c.name); Box(Modifier.align(Alignment.BottomEnd)) { Dot(online) } }
            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                Text(c.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    when {
                        !c.mutual -> "Waiting for them to add you back"
                        c.blocked -> "Blocked"
                        c.canTalkDirect -> "Press to talk direct"
                        else -> "Press to beep"
                    },
                    color = if (c.canTalkDirect && c.mutual && !c.blocked) Ok else Muted, fontSize = 13.sp,
                )
            }
            if (c.allowDirect) Icon(Icons.Default.RecordVoiceOver, "They can talk to you direct", tint = Muted, modifier = Modifier.size(18.dp))
            IconButton(onClick = onMore) { Icon(Icons.Default.MoreVert, "Options") }
        }
    }
}

/** The big walkie-talkie button. Hold to talk; release to stop. */
@Composable
private fun PttPanel(c: Contact, talk: TalkState, online: Boolean) {
    val active = talk is TalkState.Talking && talk.to == c.id
    val waiting = talk is TalkState.Requesting && talk.to == c.id
    // Pulse only while talking, so the screen isn't redrawn every frame when idle.
    val s = if (active) {
        val pulse = rememberInfiniteTransition(label = "pulse")
        pulse.animateFloat(1f, 1.08f, infiniteRepeatable(tween(600), RepeatMode.Reverse), label = "s").value
    } else 1f
    val contactId by rememberUpdatedState(c.id)

    Surface(color = Panel, shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp)) {
        Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(
                when {
                    active && (talk as TalkState.Talking).mode == "message" -> "Recording message for ${c.name}…"
                    active -> "Talking to ${c.name}"
                    waiting -> "Connecting…"
                    !online -> "${c.name} is offline. Hold to leave a message"
                    c.canTalkDirect -> "Hold to talk to ${c.name}"
                    else -> "Press to beep ${c.name}"
                },
                color = if (active) Accent else Muted, fontSize = 14.sp,
            )
            Spacer(Modifier.height(16.dp))
            Box(
                Modifier.size(132.dp).scale(s).clip(CircleShape)
                    .background(if (active) Accent else Panel2)
                    .border(3.dp, Accent, CircleShape)
                    .pointerInput(Unit) {
                        detectTapGestures(onPress = {
                            Ptt.pressTalk(contactId)
                            tryAwaitRelease()
                            Ptt.releaseTalk()
                        })
                    },
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Default.Mic, null, tint = if (active) Color.White else Accent, modifier = Modifier.size(44.dp))
                    Text(if (active) "RELEASE" else "HOLD", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = if (active) Color.White else Accent)
                }
            }
            Spacer(Modifier.height(12.dp))
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally)) {
                AssistChip(onClick = { Ptt.beep(c.id) }, label = { Text("Beep", maxLines = 1, softWrap = false) }, leadingIcon = { Icon(Icons.Default.NotificationsActive, null, Modifier.size(18.dp)) })
                var texting by remember { mutableStateOf(false) }
                AssistChip(onClick = { texting = true }, label = { Text("Message", maxLines = 1, softWrap = false) }, leadingIcon = { Icon(Icons.AutoMirrored.Filled.Chat, null, Modifier.size(18.dp)) })
                if (texting) TextDialog(c, onDismiss = { texting = false })
                var recording by remember { mutableStateOf(false) }
                AssistChip(onClick = { recording = true }, label = { Text("Voicemail", maxLines = 1, softWrap = false) }, leadingIcon = { Icon(Icons.Default.Voicemail, null, Modifier.size(18.dp)) })
                if (recording) VoicemailDialog(c, onDismiss = { recording = false })
            }
        }
    }
}

@Composable
private fun BeepDialog(from: Int) {
    AlertDialog(
        onDismissRequest = {},
        icon = { Icon(Icons.Default.NotificationsActive, null, tint = Accent) },
        title = { Text("${Ptt.nameOf(from)} is beeping you") },
        text = { Text("Talk opens a two-way channel for a few minutes. Voicemail asks them to leave a message.") },
        confirmButton = { Button(onClick = { Ptt.answerBeep(from, "accept") }) { Text("Talk") } },
        dismissButton = {
            Row {
                TextButton(onClick = { Ptt.answerBeep(from, "decline") }) { Text("Ignore") }
                TextButton(onClick = { Ptt.answerBeep(from, "voicemail") }) { Text("Voicemail") }
            }
        },
        containerColor = Panel,
    )
}

@Composable
private fun ContactOptions(c: Contact, onDismiss: () -> Unit) {
    var allow by remember { mutableStateOf(c.allowDirect) }
    var blocked by remember { mutableStateOf(c.blocked) }
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Panel,
        title = { Text(c.name) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("@${c.handle}", color = Muted)
                SwitchRow("Allow direct talk", "When ${c.name} presses, you hear them right away instead of a beep.", allow) {
                    allow = it; Ptt.contactAction { Api.setAllowDirect(c.id, it) }
                }
                SwitchRow("Block", "They can't beep, talk to or message you.", blocked) {
                    blocked = it; Ptt.contactAction { Api.setBlocked(c.id, it) }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Done") } },
        dismissButton = { TextButton(onClick = { Ptt.contactAction { Api.removeContact(c.id) }; onDismiss() }) { Text("Remove", color = MaterialTheme.colorScheme.error) } },
    )
}

@Composable
private fun AddContactDialog(onDismiss: () -> Unit) {
    var handle by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Panel,
        title = { Text("Add contact") },
        text = { OutlinedTextField(handle, { handle = it }, label = { Text("Their handle") }, prefix = { Text("@") }, singleLine = true) },
        confirmButton = { Button(onClick = { Ptt.contactAction { Api.addContact(handle) }; onDismiss() }, enabled = handle.length >= 3) { Text("Send request") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun TextDialog(c: Contact, onDismiss: () -> Unit) {
    var body by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Panel,
        title = { Text("Message ${c.name}") },
        text = { OutlinedTextField(body, { body = it.take(2000) }, label = { Text("Message", maxLines = 1, softWrap = false) }, minLines = 3) },
        confirmButton = { Button(onClick = { Ptt.sendText(c.id, body); onDismiss() }, enabled = body.isNotBlank()) { Text("Send") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun VoicemailDialog(c: Contact, onDismiss: () -> Unit) {
    val talk by Ptt.talk.collectAsStateWithLifecycle()
    val recording = talk is TalkState.Talking
    AlertDialog(
        onDismissRequest = onDismiss, containerColor = Panel,
        title = { Text("Voice message for ${c.name}") },
        text = {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Hold the button and speak (up to 60 s). Release to send.", color = Muted, textAlign = TextAlign.Center)
                Spacer(Modifier.height(16.dp))
                Box(
                    Modifier.size(96.dp).clip(CircleShape).background(if (recording) Accent else Panel2).border(2.dp, Accent, CircleShape)
                        .pointerInput(Unit) { detectTapGestures(onPress = { Ptt.pressTalk(c.id, forceMessage = true); tryAwaitRelease(); Ptt.releaseTalk() }) },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Default.Voicemail, null, tint = if (recording) Color.White else Accent, modifier = Modifier.size(36.dp)) }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("Close") } },
    )
}

// ---------------------------------------------------------------- Inbox

@Composable
private fun InboxScreen(items: List<InboxItem>) {
    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Text("Inbox", fontWeight = FontWeight.Bold, fontSize = 22.sp, modifier = Modifier.padding(20.dp, 16.dp))
        Text("Messages live on this phone only until you close the app.", color = Muted, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 20.dp))
        if (items.isEmpty()) {
            Text("No messages.", color = Muted, modifier = Modifier.fillMaxWidth().padding(top = 60.dp), textAlign = TextAlign.Center)
        }
        LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            items(items, key = { it.id }) { m ->
                Card(colors = CardDefaults.cardColors(containerColor = if (m.heard) Panel else Panel2)) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Avatar(Ptt.nameOf(m.from))
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text(Ptt.nameOf(m.from), fontWeight = FontWeight.SemiBold)
                            Text(m.text ?: "Voice message · ${m.seconds}s", color = if (m.text != null) Color.Unspecified else Muted, fontSize = 14.sp)
                            Text(DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(m.createdAt)), color = Muted, fontSize = 12.sp)
                        }
                        if (m.audio != null) IconButton(onClick = { Ptt.playMessage(m) }) { Icon(Icons.Default.PlayArrow, "Play", tint = Accent) }
                        else if (!m.heard) IconButton(onClick = { Ptt.playMessage(m) }) { Icon(Icons.Default.Done, "Mark read") }
                        IconButton(onClick = { Ptt.deleteMessage(m) }) { Icon(Icons.Default.Delete, "Delete", tint = Muted) }
                    }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- Settings

@Composable
private fun SettingsScreen() {
    var dnd by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { runCatching { dnd = Api.me().optBoolean("dnd") } }
    val uri = androidx.compose.ui.platform.LocalUriHandler.current
    val ctx = androidx.compose.ui.platform.LocalContext.current
    val appVersion = remember { runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull() ?: "?" }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).statusBarsPadding().padding(20.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text("Settings", fontWeight = FontWeight.Bold, fontSize = 22.sp)
        Card(colors = CardDefaults.cardColors(containerColor = Panel)) {
            Column(Modifier.padding(16.dp)) {
                SwitchRow("Do not disturb", "No beeps or live talk. Everything goes to voicemail.", dnd) {
                    dnd = it; Ptt.contactAction { Api.setDnd(it) }
                }
            }
        }
        Card(colors = CardDefaults.cardColors(containerColor = Panel)) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Server", fontWeight = FontWeight.SemiBold)
                Text("OpenPTT app $appVersion · protocol 1", color = Muted, fontSize = 13.sp)
                Text(Prefs.serverUrl, color = Muted)
                Text("Signed in as @${Prefs.myHandle}", color = Muted)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    EncryptionBadge()
                    Spacer(Modifier.width(8.dp))
                    Text(
                        if (isEncrypted()) "Audio, beeps and messages travel over TLS between this phone and your server."
                        else "This test server uses plain http. Use an https address for real use.",
                        color = Muted, fontSize = 13.sp,
                    )
                }
                val ping by Ptt.ping.collectAsStateWithLifecycle()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    ping?.let { PingBadge(it) } ?: Text("— ms", color = Muted, fontSize = 12.sp)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        when {
                            ping == null -> "Ping shows once you're online."
                            ping!! < 150 -> "Round trip to your server. Under 150 ms, talk feels instant."
                            ping!! < 400 -> "Round trip to your server. Expect a short lag before you're heard."
                            else -> "Round trip to your server. Slow connection: words may arrive late."
                        },
                        color = Muted, fontSize = 13.sp,
                    )
                }
                TextButton(onClick = { runCatching { uri.openUri(Prefs.serverUrl) } }, contentPadding = PaddingValues(0.dp)) {
                    Text("Manage account, devices and contacts on the web")
                }
            }
        }
        TalkControlsCard()
        OutlinedButton(onClick = { Ptt.logout() }, modifier = Modifier.fillMaxWidth()) { Text("Sign out") }
    }
}

@Composable
private fun TalkControlsCard() {
    var speaker by remember { mutableStateOf(Prefs.speakerOut) }
    var key by remember { mutableStateOf(Prefs.pttKey) }
    val learning by Ptt.learningKey.collectAsStateWithLifecycle()
    LaunchedEffect(learning) { if (!learning) key = Prefs.pttKey }
    Card(colors = CardDefaults.cardColors(containerColor = Panel)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            SwitchRow("Speaker", "Play talk through the loudspeaker. Headphones and Bluetooth headsets are used automatically when connected.", speaker) {
                speaker = it; Prefs.speakerOut = it; Ptt.audio.router?.applyRoute()
            }
            Text("Talk button", fontWeight = FontWeight.SemiBold)
            Text(
                if (learning) "Press the button you want to use…" else "Hold a phone button to talk to the selected contact: ${keyName(key)}",
                color = if (learning) Accent else Muted, fontSize = 13.sp,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                FilterChip(selected = key == 0 && !learning, onClick = { Ptt.learningKey.value = false; Prefs.pttKey = 0; key = 0 }, label = { Text("Off") })
                FilterChip(selected = key == KeyEvent.KEYCODE_VOLUME_DOWN && !learning, onClick = { Ptt.learningKey.value = false; Prefs.pttKey = KeyEvent.KEYCODE_VOLUME_DOWN; key = Prefs.pttKey }, label = { Text("Vol −") })
                FilterChip(selected = key == KeyEvent.KEYCODE_VOLUME_UP && !learning, onClick = { Ptt.learningKey.value = false; Prefs.pttKey = KeyEvent.KEYCODE_VOLUME_UP; key = Prefs.pttKey }, label = { Text("Vol +") })
                FilterChip(selected = learning || key !in setOf(0, KeyEvent.KEYCODE_VOLUME_DOWN, KeyEvent.KEYCODE_VOLUME_UP), onClick = { Ptt.learningKey.value = !learning }, label = { Text(if (learning) "Cancel" else "Other…") })
            }
            Text("Works while OpenPTT is open on screen. \"Other…\" lets you press any extra button, like a PTT or XCover key. The power button can't be used: Android reserves it.", color = Muted, fontSize = 12.sp)
        }
    }
}

private fun keyName(code: Int): String = when (code) {
    0 -> "off"
    KeyEvent.KEYCODE_VOLUME_DOWN -> "volume down"
    KeyEvent.KEYCODE_VOLUME_UP -> "volume up"
    else -> KeyEvent.keyCodeToString(code).removePrefix("KEYCODE_").replace('_', ' ').lowercase()
}

// ---------------------------------------------------------------- bits

@Composable
private fun SwitchRow(title: String, sub: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable { onChange(!checked) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) { Text(title); Text(sub, color = Muted, fontSize = 13.sp) }
        Switch(checked, onChange)
    }
}

@Composable
private fun Avatar(name: String) {
    Box(Modifier.size(42.dp).clip(CircleShape).background(Panel2), contentAlignment = Alignment.Center) {
        Text(name.split(" ").mapNotNull { it.firstOrNull()?.uppercase() }.take(2).joinToString(""), color = Accent, fontWeight = FontWeight.Bold)
    }
}

/** True when the app talks to the server over https/wss, i.e. everything is encrypted in transit. */
private fun isEncrypted() = Prefs.serverUrl.startsWith("https://", ignoreCase = true)

@Composable
private fun EncryptionBadge() {
    val on = isEncrypted()
    val color = if (on) Ok else Color(0xFFF5B942)
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(color.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(if (on) Icons.Default.Lock else Icons.Default.LockOpen, null, tint = color, modifier = Modifier.size(12.dp))
        Spacer(Modifier.width(4.dp))
        Text(if (on) "Encrypted" else "Not encrypted", color = color, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
    }
}

/** Green under 150 ms (feels instant), amber under 400 ms (a short lag), red above. */
private fun pingColor(ms: Int) = when { ms < 150 -> Ok; ms < 400 -> Color(0xFFF5B942); else -> Color(0xFFEF5350) }

@Composable
private fun PingBadge(ms: Int) {
    val color = pingColor(ms)
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(color.copy(alpha = 0.14f)).padding(horizontal = 8.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Default.NetworkCheck, null, tint = color, modifier = Modifier.size(12.dp))
        Spacer(Modifier.width(4.dp))
        Text("$ms ms", color = color, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
    }
}

@Composable
private fun Dot(on: Boolean) {
    Box(Modifier.size(10.dp).clip(CircleShape).background(if (on) Ok else Color(0xFF3A404C)))
}

@Composable
private fun SectionLabel(s: String) { Text(s.uppercase(), color = Muted, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) }
