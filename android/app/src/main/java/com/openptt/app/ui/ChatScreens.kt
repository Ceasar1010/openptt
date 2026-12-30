package com.openptt.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.openptt.app.ChatItem
import com.openptt.app.Ptt
import com.openptt.app.SendStatus
import com.openptt.app.TalkState
import com.openptt.app.audio.MuLaw
import com.openptt.app.data.Contact
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import kotlin.math.abs

private val Theirs = Color(0xFF262B35)
private val MineBrush = Brush.linearGradient(listOf(Color(0xFFFF8A3D), Color(0xFFFF4F4F)))

// ---------------------------------------------------------------- conversation list

/** iMessage-style list: one row per contact, newest conversation first, unread dot and preview. */
@Composable
fun ChatsScreen() {
    val contacts by Ptt.contacts.collectAsStateWithLifecycle()
    val chats by Ptt.chats.collectAsStateWithLifecycle()
    val online by Ptt.online.collectAsStateWithLifecycle()
    val usable = contacts.filter { it.mutual && !it.blocked }
    val rows = usable.sortedByDescending { chats[it.id]?.lastOrNull()?.at ?: 0L }

    Column(Modifier.fillMaxSize().statusBarsPadding()) {
        Text("Messages", fontWeight = FontWeight.Bold, fontSize = 30.sp, modifier = Modifier.padding(20.dp, 16.dp, 20.dp, 2.dp))
        Text("Kept on this phone only until you close the app.", color = Muted, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 20.dp))
        if (rows.isEmpty()) {
            Text("No contacts yet. Add someone on the Talk tab.", color = Muted, textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth().padding(top = 60.dp))
        }
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(vertical = 8.dp)) {
            items(rows, key = { it.id }) { c ->
                val list = chats[c.id].orEmpty()
                val last = list.lastOrNull()
                val unread = list.count { !it.read }
                Row(
                    Modifier.fillMaxWidth().clickable { Ptt.openChat.value = c.id }.padding(start = 8.dp, end = 16.dp, top = 10.dp, bottom = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.width(14.dp), contentAlignment = Alignment.Center) {
                        if (unread > 0) Box(Modifier.size(10.dp).clip(CircleShape).background(Accent))
                    }
                    Box { ChatAvatar(c.name, 50.dp); if (c.id in online) Box(Modifier.align(Alignment.BottomEnd).size(14.dp).clip(CircleShape).background(Bg).padding(2.dp).clip(CircleShape).background(Ok)) }
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(c.name, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            if (last != null) Text(listTime(last.at), color = Muted, fontSize = 13.sp)
                            Icon(Icons.Default.ChevronRight, null, tint = Muted.copy(alpha = .6f), modifier = Modifier.size(18.dp))
                        }
                        Text(last?.let { preview(it) } ?: if (c.id in online) "Online" else "No messages yet",
                            color = if (unread > 0) Color.White else Muted, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                }
                HorizontalDivider(Modifier.padding(start = 84.dp), color = Panel2)
            }
        }
    }
}

private fun preview(i: ChatItem): String = when {
    i.event == "beep" -> if (i.mine) "You beeped them" else "Beeped you"
    i.event == "talk" -> if (i.mine) "You talked · ${dur(i.seconds)}" else "Talked to you · ${dur(i.seconds)}"
    i.audio != null -> (if (i.mine) "You: " else "") + "Voice message · ${dur(i.voiceSeconds)}"
    else -> (if (i.mine) "You: " else "") + (i.text ?: "")
}

// ---------------------------------------------------------------- conversation

@Composable
fun ChatScreen(c: Contact) {
    val chats by Ptt.chats.collectAsStateWithLifecycle()
    val online by Ptt.online.collectAsStateWithLifecycle()
    val talk by Ptt.talk.collectAsStateWithLifecycle()
    val speaking by Ptt.speaking.collectAsStateWithLifecycle()
    val items = chats[c.id].orEmpty()
    val isOnline = c.id in online
    val listState = rememberLazyListState()
    var menu by remember { mutableStateOf(false) }

    BackHandler { Ptt.openChat.value = null }
    LaunchedEffect(c.id, items.size) {
        Ptt.markRead(c.id)
        if (items.isNotEmpty()) listState.animateScrollToItem(items.size - 1)
    }

    Column(Modifier.fillMaxSize().background(Bg).statusBarsPadding().imePadding()) {
        // Header: back, centered avatar + name like a messaging app, beep shortcut.
        Box(Modifier.fillMaxWidth().background(Panel).padding(vertical = 6.dp)) {
            IconButton(onClick = { Ptt.openChat.value = null }, modifier = Modifier.align(Alignment.CenterStart)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back", tint = Accent)
            }
            Column(Modifier.align(Alignment.Center), horizontalAlignment = Alignment.CenterHorizontally) {
                ChatAvatar(c.name, 36.dp)
                Text(c.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
                Text(when {
                    speaking == c.id -> "Talking…"
                    isOnline -> if (c.canTalkDirect) "Online · direct talk" else "Online"
                    else -> "Offline"
                }, fontSize = 11.sp, color = if (speaking == c.id || isOnline) Ok else Muted)
            }
            Row(Modifier.align(Alignment.CenterEnd)) {
                IconButton(onClick = { Ptt.beep(c.id) }) { Icon(Icons.Default.NotificationsActive, "Beep", tint = Accent) }
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Default.MoreVert, "More", tint = Muted) }
                    DropdownMenu(menu, onDismissRequest = { menu = false }) {
                        DropdownMenuItem(text = { Text("Clear conversation") }, onClick = { Ptt.clearChat(c.id); menu = false })
                    }
                }
            }
        }

        LazyColumn(Modifier.weight(1f).fillMaxWidth(), state = listState, contentPadding = PaddingValues(horizontal = 12.dp, vertical = 12.dp)) {
            if (items.isEmpty()) item {
                Column(Modifier.fillMaxWidth().padding(top = 60.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    ChatAvatar(c.name, 72.dp)
                    Spacer(Modifier.height(10.dp))
                    Text(c.name, fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
                    Text("@${c.handle}", color = Muted, fontSize = 13.sp)
                    Spacer(Modifier.height(14.dp))
                    Text("Send a message, or hold the mic to record a voice message.", color = Muted, fontSize = 13.sp, textAlign = TextAlign.Center)
                }
            }
            items(items.size, key = { items[it].id }) { i ->
                val item = items[i]
                val prev = items.getOrNull(i - 1)
                val next = items.getOrNull(i + 1)
                if (prev == null || item.at - prev.at > 15 * 60_000) TimeHeader(item.at)
                val groupedWithNext = next != null && next.event == null && item.event == null && next.mine == item.mine && next.at - item.at < 60_000
                val groupedWithPrev = prev != null && prev.event == null && item.event == null && prev.mine == item.mine && item.at - prev.at < 60_000 && !(item.at - prev.at > 15 * 60_000)
                when {
                    item.event != null -> EventLine(item, c.name)
                    else -> Bubble(item, tail = !groupedWithNext, top = if (groupedWithPrev) 2.dp else 8.dp)
                }
                // Status under our latest sent message, like "Delivered".
                if (item.mine && item.event == null && item.status != null && items.subList(i + 1, items.size).none { it.mine && it.event == null }) {
                    StatusLine(item)
                }
            }
        }

        Composer(c, talk)
    }
}

@Composable
private fun TimeHeader(at: Long) {
    Text(headerTime(at), color = Muted, fontSize = 11.sp, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp))
}

@Composable
private fun EventLine(item: ChatItem, name: String) {
    val text = when (item.event) {
        "beep" -> if (item.mine) "🔔 You beeped $name" else "🔔 $name beeped you"
        else -> if (item.mine) "🎙 You talked · ${dur(item.seconds)}" else "🔊 $name talked · ${dur(item.seconds)}"
    }
    Box(Modifier.fillMaxWidth().padding(vertical = 8.dp), contentAlignment = Alignment.Center) {
        Text("$text · ${shortTime(item.at)}", color = Muted, fontSize = 12.sp,
            modifier = Modifier.clip(RoundedCornerShape(50)).background(Panel).padding(horizontal = 12.dp, vertical = 5.dp))
    }
}

@Composable
private fun Bubble(item: ChatItem, tail: Boolean, top: Dp) {
    val r = 20.dp; val t = 6.dp
    val shape = if (item.mine) RoundedCornerShape(r, r, if (tail) t else r, r) else RoundedCornerShape(r, r, r, if (tail) t else r)
    Row(Modifier.fillMaxWidth().padding(top = top), horizontalArrangement = if (item.mine) Arrangement.End else Arrangement.Start) {
        val base = Modifier.widthIn(max = 280.dp).clip(shape).let { if (item.mine) it.background(MineBrush) else it.background(Theirs) }
        if (item.audio != null) VoiceBubble(item, base)
        else Text(item.text ?: "", color = Color.White, fontSize = 16.sp, lineHeight = 21.sp,
            modifier = base.padding(horizontal = 14.dp, vertical = 9.dp))
    }
}

@Composable
private fun VoiceBubble(item: ChatItem, base: Modifier) {
    val bars = remember(item.id) { waveform(item.audio!!, 28) }
    val tint = if (item.mine) Color.White else Accent
    Row(base.clickable { Ptt.playVoice(item) }.padding(start = 6.dp, end = 14.dp, top = 6.dp, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(34.dp).clip(CircleShape).background(if (item.mine) Color.White.copy(alpha = .22f) else Accent.copy(alpha = .18f)), contentAlignment = Alignment.Center) {
            Icon(Icons.Default.PlayArrow, "Play", tint = tint, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.width(8.dp))
        Row(Modifier.height(28.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            bars.forEach { v -> Box(Modifier.width(3.dp).fillMaxHeight(0.18f + 0.82f * v).clip(RoundedCornerShape(2.dp)).background(tint.copy(alpha = .85f))) }
        }
        Spacer(Modifier.width(10.dp))
        Text(dur(item.voiceSeconds), color = if (item.mine) Color.White else Muted, fontSize = 13.sp)
    }
}

@Composable
private fun StatusLine(item: ChatItem) {
    val (text, color) = when (item.status) {
        SendStatus.Sending -> "Sending…" to Muted
        SendStatus.Delivered -> "Delivered" to Muted
        SendStatus.Saved -> (item.note ?: "Saved for later") to Muted
        SendStatus.NotDelivered -> ("Not delivered" + (item.note?.let { ": $it" } ?: "")) to Color(0xFFEF5350)
        null -> "" to Muted
    }
    Text(text, color = color, fontSize = 11.sp, textAlign = TextAlign.End, modifier = Modifier.fillMaxWidth().padding(top = 3.dp, end = 6.dp))
}

/** Text field like a messaging app, send arrow when typing, otherwise a hold-to-record mic. */
@Composable
private fun Composer(c: Contact, talk: TalkState) {
    var text by rememberSaveable(c.id) { mutableStateOf("") }
    val recording = talk is TalkState.Talking && talk.to == c.id && talk.mode == "message"
    val connecting = talk is TalkState.Requesting && talk.to == c.id
    val contactId by rememberUpdatedState(c.id)
    Column(Modifier.fillMaxWidth().background(Bg).navigationBarsPadding()) {
        if (recording || connecting) {
            Text(if (recording) "● Recording… release to send" else "Starting…", color = Accent, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 6.dp))
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.Bottom) {
            Box(
                Modifier.weight(1f).heightIn(min = 40.dp).clip(RoundedCornerShape(20.dp)).background(Panel)
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (text.isEmpty()) Text("Message", color = Muted, fontSize = 16.sp)
                BasicTextField(text, { v -> text = v.take(2000) }, textStyle = TextStyle(color = Color.White, fontSize = 16.sp),
                    cursorBrush = SolidColor(Accent), maxLines = 5, modifier = Modifier.fillMaxWidth())
            }
            Spacer(Modifier.width(8.dp))
            if (text.isNotBlank()) {
                Box(Modifier.size(40.dp).clip(CircleShape).background(MineBrush).clickable { Ptt.sendText(c.id, text); text = "" }, contentAlignment = Alignment.Center) {
                    Icon(Icons.Default.ArrowUpward, "Send", tint = Color.White)
                }
            } else {
                Box(
                    Modifier.size(40.dp).clip(CircleShape).background(if (recording) Accent else Panel)
                        .pointerInput(Unit) { detectTapGestures(onPress = { Ptt.pressTalk(contactId, forceMessage = true); tryAwaitRelease(); Ptt.releaseTalk() }) },
                    contentAlignment = Alignment.Center,
                ) { Icon(Icons.Default.Mic, "Hold to record a voice message", tint = if (recording) Color.White else Accent) }
            }
        }
    }
}

// ---------------------------------------------------------------- helpers

@Composable
fun ChatAvatar(name: String, size: Dp) {
    Box(Modifier.size(size).clip(CircleShape).background(Brush.linearGradient(listOf(Color(0xFF4A5160), Color(0xFF2E333D)))), contentAlignment = Alignment.Center) {
        Text(name.split(" ").mapNotNull { it.firstOrNull()?.uppercase() }.take(2).joinToString(""),
            color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = (size.value * 0.38f).sp)
    }
}

/** Loudness of [n] slices of a mu-law clip, scaled 0..1, for the bubble's waveform. */
private fun waveform(mulaw: ByteArray, n: Int): List<Float> {
    if (mulaw.isEmpty()) return List(n) { 0f }
    val pcm = MuLaw.decode(mulaw, 0, mulaw.size)
    val step = maxOf(1, pcm.size / n)
    val levels = (0 until n).map { k ->
        var sum = 0L; var cnt = 0
        var i = k * step
        while (i < minOf(pcm.size, (k + 1) * step)) { sum += abs(pcm[i].toInt()); cnt++; i += 4 }
        if (cnt == 0) 0f else sum.toFloat() / cnt
    }
    val max = levels.maxOrNull()?.takeIf { it > 0f } ?: 1f
    return levels.map { (it / max).coerceIn(0f, 1f) }
}

private fun dur(s: Int) = "%d:%02d".format(s / 60, s % 60)
private fun shortTime(at: Long) = DateFormat.getTimeInstance(DateFormat.SHORT).format(Date(at))

private fun sameDay(a: Long, b: Long): Boolean {
    val x = Calendar.getInstance().apply { timeInMillis = a }; val y = Calendar.getInstance().apply { timeInMillis = b }
    return x.get(Calendar.YEAR) == y.get(Calendar.YEAR) && x.get(Calendar.DAY_OF_YEAR) == y.get(Calendar.DAY_OF_YEAR)
}

private fun headerTime(at: Long): String {
    val now = System.currentTimeMillis()
    return when {
        sameDay(at, now) -> "Today ${shortTime(at)}"
        sameDay(at, now - 86_400_000) -> "Yesterday ${shortTime(at)}"
        else -> DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(at))
    }
}

private fun listTime(at: Long): String {
    val now = System.currentTimeMillis()
    return when {
        sameDay(at, now) -> shortTime(at)
        sameDay(at, now - 86_400_000) -> "Yesterday"
        else -> DateFormat.getDateInstance(DateFormat.SHORT).format(Date(at))
    }
}
