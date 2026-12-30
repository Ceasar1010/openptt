package com.openptt.app.audio

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.AudioTrack
import android.media.MediaRecorder
import android.media.ToneGenerator
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.NoiseSuppressor
import java.util.concurrent.LinkedBlockingQueue
import kotlin.concurrent.thread

/**
 * Mic capture and speaker playback at 16 kHz mono.
 * Frames are 20 ms = 320 samples = 320 mu-law bytes.
 */
class AudioEngine {
    /** Set once at app start; routes output to speaker / headset. */
    var router: AudioRouter? = null

    companion object {
        const val RATE = 16_000
        const val FRAME = 320
    }

    @Volatile private var recording = false
    private var recordThread: Thread? = null

    private val playQueue = LinkedBlockingQueue<ShortArray>()
    private var track: AudioTrack? = null
    private val tones = runCatching { ToneGenerator(AudioManager.STREAM_MUSIC, 90) }.getOrNull()

    /** Starts the mic; [onFrame] receives mu-law frames on a background thread. */
    @SuppressLint("MissingPermission")
    fun startRecording(onFrame: (ByteArray) -> Unit) {
        if (recording) return
        recording = true
        router?.touch()
        recordThread = thread(name = "ptt-mic", priority = Thread.MAX_PRIORITY) {
            val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            val rec = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, maxOf(min, FRAME * 2 * 4))
            if (rec.state != AudioRecord.STATE_INITIALIZED) { recording = false; rec.release(); return@thread }
            val ns = if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(rec.audioSessionId)?.apply { enabled = true } else null
            val aec = if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(rec.audioSessionId)?.apply { enabled = true } else null
            val pcm = ShortArray(FRAME)
            rec.startRecording()
            try {
                while (recording) {
                    var got = 0
                    while (got < FRAME && recording) {
                        val n = rec.read(pcm, got, FRAME - got)
                        if (n <= 0) break
                        got += n
                    }
                    if (got == FRAME) {
                        router?.touch()
                        val out = ByteArray(FRAME)
                        MuLaw.encode(pcm, FRAME, out)
                        onFrame(out)
                    }
                }
            } finally {
                rec.stop(); rec.release(); ns?.release(); aec?.release()
            }
        }
    }

    fun stopRecording() {
        recording = false
        recordThread?.join(300)
        recordThread = null
    }

    /** Queue mu-law audio for playback (live stream or a voice message). */
    fun play(mulaw: ByteArray, offset: Int = 0, length: Int = mulaw.size - offset) {
        router?.touch()
        ensureTrack()
        var i = 0
        while (i < length) {
            val n = minOf(FRAME, length - i)
            playQueue.offer(MuLaw.decode(mulaw, offset + i, n))
            i += n
        }
    }

    fun stopPlayback() { playQueue.clear(); track?.pause(); track?.flush(); track?.play() }

    @Synchronized
    private fun ensureTrack() {
        if (track != null) return
        val min = AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        val t = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
            .setBufferSizeInBytes(maxOf(min, FRAME * 2 * 6))
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        t.play()
        track = t
        thread(name = "ptt-speaker", isDaemon = true) {
            while (true) {
                val buf = playQueue.take()
                router?.touch()
                t.write(buf, 0, buf.size)
            }
        }
    }

    fun beep() { tones?.startTone(ToneGenerator.TONE_PROP_BEEP2, 250) }
    fun chirpStart() { tones?.startTone(ToneGenerator.TONE_PROP_ACK, 120) }
    fun chirpEnd() { tones?.startTone(ToneGenerator.TONE_PROP_PROMPT, 120) }
    fun ring() { tones?.startTone(ToneGenerator.TONE_SUP_RINGTONE, 1500) }
}
