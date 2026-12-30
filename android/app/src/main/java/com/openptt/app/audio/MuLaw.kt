package com.openptt.app.audio

/** G.711 mu-law: 16-bit PCM <-> 8-bit. Simple, fast, good enough for voice; easy to port to an ESP32. */
object MuLaw {
    private const val BIAS = 0x84
    private const val CLIP = 32635
    private val decodeTable = ShortArray(256) { decode(it.toByte()) }

    fun encode(sample: Short): Byte {
        var s = sample.toInt()
        val sign = (s shr 8) and 0x80
        if (sign != 0) s = -s
        if (s > CLIP) s = CLIP
        s += BIAS
        var exponent = 7
        var mask = 0x4000
        while (exponent > 0 && (s and mask) == 0) { exponent--; mask = mask shr 1 }
        val mantissa = (s shr (exponent + 3)) and 0x0F
        return (sign or (exponent shl 4) or mantissa).inv().toByte()
    }

    private fun decode(b: Byte): Short {
        val u = b.toInt().inv() and 0xFF
        val sign = u and 0x80
        val exponent = (u shr 4) and 0x07
        val mantissa = u and 0x0F
        var s = ((mantissa shl 3) + BIAS) shl exponent
        s -= BIAS
        return (if (sign != 0) -s else s).toShort()
    }

    fun encode(pcm: ShortArray, n: Int, out: ByteArray, offset: Int = 0) { for (i in 0 until n) out[offset + i] = encode(pcm[i]) }
    fun decode(src: ByteArray, from: Int, n: Int): ShortArray = ShortArray(n) { decodeTable[src[from + it].toInt() and 0xFF] }
}
