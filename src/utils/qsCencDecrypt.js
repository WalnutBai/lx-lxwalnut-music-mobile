import CryptoJS from 'crypto-js'

// 汽水 CENC 音频本地解密器（纯 JS，1:1 复刻 qishui_decrypt.dart）
// spade_a -> AES key -> AES-128-CTR 逐样本解密 -> 重建 FLAC / MP4

const SBOX = [
  0x63,0x7c,0x77,0x7b,0xf2,0x6b,0x6f,0xc5,0x30,0x01,0x67,0x2b,0xfe,0xd7,0xab,0x76,
  0xca,0x82,0xc9,0x7d,0xfa,0x59,0x47,0xf0,0xad,0xd4,0xa2,0xaf,0x9c,0xa4,0x72,0xc0,
  0xb7,0xfd,0x93,0x26,0x36,0x3f,0xf7,0xcc,0x34,0xa5,0xe5,0xf1,0x71,0xd8,0x31,0x15,
  0x04,0xc7,0x23,0xc3,0x18,0x96,0x05,0x9a,0x07,0x12,0x80,0xe2,0xeb,0x27,0xb2,0x75,
  0x09,0x83,0x2c,0x1a,0x1b,0x6e,0x5a,0xa0,0x52,0x3b,0xd6,0xb3,0x29,0xe3,0x2f,0x84,
  0x53,0xd1,0x00,0xed,0x20,0xfc,0xb1,0x5b,0x6a,0xcb,0xbe,0x39,0x4a,0x4c,0x58,0xcf,
  0xd0,0xef,0xaa,0xfb,0x43,0x4d,0x33,0x85,0x45,0xf9,0x02,0x7f,0x50,0x3c,0x9f,0xa8,
  0x51,0xa3,0x40,0x8f,0x92,0x9d,0x38,0xf5,0xbc,0xb6,0xda,0x21,0x10,0xff,0xf3,0xd2,
  0xcd,0x0c,0x13,0xec,0x5f,0x97,0x44,0x17,0xc4,0xa7,0x7e,0x3d,0x64,0x5d,0x19,0x73,
  0x60,0x81,0x4f,0xdc,0x22,0x2a,0x90,0x88,0x46,0xee,0xb8,0x14,0xde,0x5e,0x0b,0xdb,
  0xe0,0x32,0x3a,0x0a,0x49,0x06,0x24,0x5c,0xc2,0xd3,0xac,0x62,0x91,0x95,0xe4,0x79,
  0xe7,0xc8,0x37,0x6d,0x8d,0xd5,0x4e,0xa9,0x6c,0x56,0xf4,0xea,0x65,0x7a,0xae,0x08,
  0xba,0x78,0x25,0x2e,0x1c,0xa6,0xb4,0xc6,0xe8,0xdd,0x74,0x1f,0x4b,0xbd,0x8b,0x8a,
  0x70,0x3e,0xb5,0x66,0x48,0x03,0xf6,0x0e,0x61,0x35,0x57,0xb9,0x86,0xc1,0x1d,0x9e,
  0xe1,0xf8,0x98,0x11,0x69,0xd9,0x8e,0x94,0x9b,0x1e,0x87,0xe9,0xce,0x55,0x28,0xdf,
  0x8c,0xa1,0x89,0x0d,0xbf,0xe6,0x42,0x68,0x41,0x99,0x2d,0x0f,0xb0,0x54,0xbb,0x16,
]
const RCON = [0x01,0x02,0x04,0x08,0x10,0x20,0x40,0x80,0x1b,0x36]

function expandKey(key) {
  const w = Array.from({ length: 44 }, () => new Array(4).fill(0))
  for (let i = 0; i < 4; i++) {
    w[i][0] = key[i * 4]; w[i][1] = key[i * 4 + 1]
    w[i][2] = key[i * 4 + 2]; w[i][3] = key[i * 4 + 3]
  }
  for (let i = 4; i < 44; i++) {
    const t = w[i - 1].slice()
    if (i % 4 === 0) {
      const tmp = t[0]
      t[0] = SBOX[t[1]] ^ RCON[(i / 4) - 1]
      t[1] = SBOX[t[2]]; t[2] = SBOX[t[3]]; t[3] = SBOX[tmp]
    }
    for (let j = 0; j < 4; j++) w[i][j] = w[i - 4][j] ^ t[j]
  }
  // 44 个 32 位轮密钥字（列主序，大端），供 T-table AES 直接消费。
  // 之前输出 11×16 的普通数组 + 逐字节处理，Hermes 无 JIT 下真机一首歌要 50 秒。
  const K = new Uint32Array(44)
  for (let i = 0; i < 44; i++) {
    const cw = w[i]
    K[i] = ((cw[0] << 24) | (cw[1] << 16) | (cw[2] << 8) | cw[3]) >>> 0
  }
  return K
}
const xtime = (x) => ((x << 1) ^ ((x & 0x80) ? 0x1b : 0)) & 0xff

// AES T-table：把 SubBytes + ShiftRows + MixColumns 合成每列 4 次查表 + 异或。
// 实测与逐字节实现输出完全一致（200/200 随机块），Node 上快 ~8x；
// 关键是 Hermes 无 JIT，逐字节版真机解密 10930 样本要 ~50 秒（见日志），
// T-table 把每样本 AES 块操作数从 ~150 降到 ~40，真机预计降到 ~6 秒。
const TE0 = new Uint32Array(256), TE1 = new Uint32Array(256),
      TE2 = new Uint32Array(256), TE3 = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  const s = SBOX[i], x2 = xtime(s), x3 = x2 ^ s
  TE0[i] = ((x2 << 24) | (s << 16) | (s << 8) | x3) >>> 0
  TE1[i] = ((x3 << 24) | (x2 << 16) | (s << 8) | s) >>> 0
  TE2[i] = ((s << 24) | (x3 << 16) | (x2 << 8) | s) >>> 0
  TE3[i] = ((s << 24) | (s << 16) | (x3 << 8) | x2) >>> 0
}
function encryptBlock(K, input) {
  let s0 = ((input[0] << 24) | (input[1] << 16) | (input[2] << 8) | input[3]) >>> 0
  let s1 = ((input[4] << 24) | (input[5] << 16) | (input[6] << 8) | input[7]) >>> 0
  let s2 = ((input[8] << 24) | (input[9] << 16) | (input[10] << 8) | input[11]) >>> 0
  let s3 = ((input[12] << 24) | (input[13] << 16) | (input[14] << 8) | input[15]) >>> 0
  s0 ^= K[0]; s1 ^= K[1]; s2 ^= K[2]; s3 ^= K[3]
  for (let r = 1; r < 10; r++) {
    const o = r * 4
    const t0 = (TE0[s0 >>> 24] ^ TE1[(s1 >>> 16) & 0xff] ^ TE2[(s2 >>> 8) & 0xff] ^ TE3[s3 & 0xff] ^ K[o]) >>> 0
    const t1 = (TE0[s1 >>> 24] ^ TE1[(s2 >>> 16) & 0xff] ^ TE2[(s3 >>> 8) & 0xff] ^ TE3[s0 & 0xff] ^ K[o + 1]) >>> 0
    const t2 = (TE0[s2 >>> 24] ^ TE1[(s3 >>> 16) & 0xff] ^ TE2[(s0 >>> 8) & 0xff] ^ TE3[s1 & 0xff] ^ K[o + 2]) >>> 0
    const t3 = (TE0[s3 >>> 24] ^ TE1[(s0 >>> 16) & 0xff] ^ TE2[(s1 >>> 8) & 0xff] ^ TE3[s2 & 0xff] ^ K[o + 3]) >>> 0
    s0 = t0; s1 = t1; s2 = t2; s3 = t3
  }
  const o = 40
  // 最后一轮不做 MixColumns，用 SBOX 直接查表（注意 f0..f3 用旧 s 值，须先算完再异或）
  const f0 = ((SBOX[s0 >>> 24] << 24) | (SBOX[(s1 >>> 16) & 0xff] << 16) | (SBOX[(s2 >>> 8) & 0xff] << 8) | SBOX[s3 & 0xff]) >>> 0
  const f1 = ((SBOX[s1 >>> 24] << 24) | (SBOX[(s2 >>> 16) & 0xff] << 16) | (SBOX[(s3 >>> 8) & 0xff] << 8) | SBOX[s0 & 0xff]) >>> 0
  const f2 = ((SBOX[s2 >>> 24] << 24) | (SBOX[(s3 >>> 16) & 0xff] << 16) | (SBOX[(s0 >>> 8) & 0xff] << 8) | SBOX[s1 & 0xff]) >>> 0
  const f3 = ((SBOX[s3 >>> 24] << 24) | (SBOX[(s0 >>> 16) & 0xff] << 16) | (SBOX[(s1 >>> 8) & 0xff] << 8) | SBOX[s2 & 0xff]) >>> 0
  s0 = (f0 ^ K[o]) >>> 0; s1 = (f1 ^ K[o + 1]) >>> 0
  s2 = (f2 ^ K[o + 2]) >>> 0; s3 = (f3 ^ K[o + 3]) >>> 0
  return [
    (s0 >>> 24) & 0xff, (s0 >>> 16) & 0xff, (s0 >>> 8) & 0xff, s0 & 0xff,
    (s1 >>> 24) & 0xff, (s1 >>> 16) & 0xff, (s1 >>> 8) & 0xff, s1 & 0xff,
    (s2 >>> 24) & 0xff, (s2 >>> 16) & 0xff, (s2 >>> 8) & 0xff, s2 & 0xff,
    (s3 >>> 24) & 0xff, (s3 >>> 16) & 0xff, (s3 >>> 8) & 0xff, s3 & 0xff,
  ]
}

class AESCTR {
  // rk 为预计算的 round keys（整首歌只 expandKey 一次），避免每样本重复扩展密钥。
  constructor(rk, iv) { this.rk = rk; this.counter = Array.from(iv); this.keystream = null; this.offset = 16 }
  nextBlock() {
    this.keystream = encryptBlock(this.rk, this.counter)
    this.offset = 0
    for (let i = 15; i >= 0; i--) { this.counter[i] = (this.counter[i] + 1) & 0xff; if (this.counter[i] !== 0) break }
  }
  decrypt(data) {
    const out = new Uint8Array(data.length)
    let pos = 0
    while (pos < data.length) {
      if (this.offset >= 16) this.nextBlock()
      const n = Math.min(16 - this.offset, data.length - pos)
      for (let i = 0; i < n; i++) out[pos + i] = data[pos + i] ^ this.keystream[this.offset + i]
      this.offset += n; pos += n
    }
    return out
  }
}

// ---- spade_a -> hex key ----
function decodeBase36(cp) {
  if (cp >= 48 && cp <= 57) return cp - 48
  if (cp >= 97 && cp <= 122) return cp - 97 + 10
  return 0xFF
}
function bitCount(n) { let v = 0; while (n > 0) { v += n & 1; n >>= 1 } return v }
function decryptSpadeInner(spadeKey) {
  const result = Uint8Array.from(spadeKey)
  const buffer = new Uint8Array(spadeKey.length + 2)
  buffer[0] = 0xFA; buffer[1] = 0x55
  buffer.set(spadeKey, 2)
  for (let i = 0; i < result.length; i++) {
    let value = (spadeKey[i] ^ buffer[i]) - bitCount(i) - 21
    while (value < 0) value += 0xFF
    result[i] = value & 0xff
  }
  return result
}
function base64Decode(str) {
  return new Uint8Array(Buffer.from(str.trim(), 'base64'))
}
function decryptSpadeA(spadeA) {
  try {
    const bytes = base64Decode(spadeA)
    if (bytes.length < 3) return ''
    const paddingLength = (bytes[0] ^ bytes[1] ^ bytes[2]) - 48
    if (bytes.length < paddingLength + 2) return ''
    const inner = bytes.subarray(1, bytes.length - paddingLength)
    const decoded = decryptSpadeInner(inner)
    if (!decoded.length) return ''
    const skip = decodeBase36(decoded[0])
    const msgLen = bytes.length - paddingLength - 2
    const end = 1 + msgLen - skip
    if (end > decoded.length || end < 1) return ''
    return Buffer.from(decoded.subarray(1, end)).toString('utf8')
  } catch { return '' }
}
function hexDecode(s) {
  const out = new Uint8Array(s.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = (parseInt(s[i*2],16) << 4) | parseInt(s[i*2+1],16)
  return out
}
function resolveKey({ spadeA, hexKey } = {}) {
  if (hexKey && /^[a-f0-9]{32}$/i.test(hexKey.trim())) return hexDecode(hexKey.trim().toLowerCase())
  if (spadeA) {
    const h = decryptSpadeA(spadeA).trim()
    if (/^[a-f0-9]{32}$/i.test(h)) return hexDecode(h.toLowerCase())
  }
  throw new Error('无法从 spade_a/key 解析出合法 AES-128 密钥')
}

// ---- MP4 box ----
function u32(d, o) {
  if (o < 0 || o + 4 > d.length) return 0
  return ((d[o] << 24) | (d[o+1] << 16) | (d[o+2] << 8) | d[o+3]) >>> 0
}
function w32(v) { return new Uint8Array([(v>>>24)&0xff,(v>>>16)&0xff,(v>>>8)&0xff,v&0xff]) }
function strAt(d, s, e) { let out = ''; for (let i = s; i < e; i++) out += String.fromCharCode(d[i]); return out }
function findBox(d, type, start = 0, end = d.length) {
  let pos = start
  while (pos < end) {
    if (pos + 8 > end) break
    const sz = u32(d, pos)
    if (sz < 8 || pos + sz > end) break
    const t = strAt(d, pos + 4, pos + 8)
    if (t === type) return { type: t, offset: pos, size: sz, dataStart: pos + 8, dataEnd: pos + sz }
    const r = findBox(d, type, pos + 8, pos + sz)
    if (r) return r
    pos += sz
  }
  return null
}
function parseSamples(d) {
  const stsz = findBox(d, 'stsz')
  const sampleSize = u32(d, stsz.dataStart + 4)
  const count = u32(d, stsz.dataStart + 8)
  const sizes = []
  if (sampleSize !== 0) { for (let i = 0; i < count; i++) sizes.push(sampleSize) }
  else { for (let i = 0; i < count; i++) sizes.push(u32(d, stsz.dataStart + 12 + i * 4)) }
  const senc = findBox(d, 'senc')
  const ivCount = u32(d, senc.dataStart + 4)
  const ivs = []
  for (let i = 0; i < ivCount; i++) {
    const off = senc.dataStart + 8 + i * 8
    const iv = new Uint8Array(16)
    iv.set(d.subarray(off, off + 8), 0)
    ivs.push(iv)
  }
  const mdat = findBox(d, 'mdat')
  const moov = findBox(d, 'moov')
  const ftyp = findBox(d, 'ftyp')
  const stsd = findBox(d, 'stsd')
  return { sizes, ivs, mdatDataStart: mdat.dataStart, moov, ftyp, stsd }
}
function findFlacMeta(stsdData) {
  const marker = [0x66,0x64,0x4c,0x61] // dfLa
  for (let i = 4; i < stsdData.length - 4; i++) {
    if (stsdData[i]===marker[0] && stsdData[i+1]===marker[1] && stsdData[i+2]===marker[2] && stsdData[i+3]===marker[3]) {
      const boxSize = u32(stsdData, i - 4)
      if (boxSize >= 8 && i - 4 + boxSize <= stsdData.length) return stsdData.subarray(i + 4, i - 4 + boxSize)
    }
  }
  return null
}
function concat(parts) {
  let total = 0
  for (const p of parts) total += p.length
  const out = new Uint8Array(total)
  let off = 0
  for (const p of parts) { out.set(p, off); off += p.length }
  return out
}

const ENCRYPTED_BOXES = new Set(['senc','saio','saiz','sinf','schi','tenc','schm','frma'])
const CONTAINER_BOXES = new Set(['moov','trak','mdia','minf','stbl','stsd'])

// 逐样本解密：同步版与异步分块版共用的样本循环体。
// 把 decryptOne(i) 抽出来，两种调度策略（纯同步 / 每 400 个让出主线程）各自驱动。
function prepareSamples(input, key) {
  const info = parseSamples(input)
  const rk = expandKey(key) // 密钥扩展只做一次；此前每个样本都重做（1 万次 × 44 轮）
  const d = input
  const decrypted = []
  let off = info.mdatDataStart
  const total = info.sizes.length
  const decryptOne = (i) => {
    const sz = info.sizes[i]
    if (off + sz > d.length) throw new Error('样本数据越界')
    const ctr = new AESCTR(rk, info.ivs[i])
    decrypted.push(ctr.decrypt(d.subarray(off, off + sz)))
    off += sz
  }
  return { info, decrypted, total, decryptOne }
}

export function decryptAudio(input, key) {
  const { info, decrypted, total, decryptOne } = prepareSamples(input, key)
  for (let i = 0; i < total; i++) decryptOne(i)
  return buildOutput(input, key, info, decrypted)
}

// 异步分块版：每 CHUNK 个样本 await yieldFn 一次，Hermes 主线程不会被长任务冻结，
// 播放界面状态（音质徽章 / 缓冲圈）能正常刷新。yieldFn 默认用 setTimeout(0) 让出。
export async function decryptAudioAsync(input, key, yieldFn, onProgress) {
  const { info, decrypted, total, decryptOne } = prepareSamples(input, key)
  const CHUNK = 400
  const yieldToMain = yieldFn || (() => new Promise((r) => setTimeout(r, 0)))
  for (let i = 0; i < total; i++) {
    decryptOne(i)
    if ((i + 1) % CHUNK === 0) {
      if (onProgress) onProgress(i + 1, total)
      await yieldToMain()
    }
  }
  if (onProgress && total % CHUNK !== 0) onProgress(total, total)
  return buildOutput(input, key, info, decrypted)
}

function buildOutput(d, key, info, decrypted) {

  // FLAC 档
  const stsdData = d.subarray(info.stsd.dataStart, info.stsd.dataEnd)
  const flacMeta = findFlacMeta(stsdData)
  if (flacMeta) {
    const metaStart = flacMeta.length > 4 ? 4 : 0
      const out = concat([
      Buffer.from('fLaC', 'utf8'),
      flacMeta.subarray(metaStart),
      ...decrypted,
    ])
    return { buffer: out, extension: 'flac', contentType: 'audio/flac', codec: 'flac', sampleCount: info.sizes.length }
  }

  // AAC 档：重建 MP4
  const stsc = findBox(d, 'stsc')
  const stco = findBox(d, 'stco')
  const entryCount = u32(d, stsc.dataStart + 4)
  const entries = []
  for (let i = 0; i < entryCount; i++) {
    const b = stsc.dataStart + 8 + i * 12
    entries.push([u32(d, b), u32(d, b + 4)])
  }
  const chunkCount = u32(d, stco.dataStart + 4)
  const stcoHeader = d.subarray(stco.dataStart, stco.dataStart + 8)

  function calcOffsets(base) {
    const offsets = []
    let cur = base, si = 0
    for (let ci = 1; ci <= chunkCount; ci++) {
      offsets.push(cur)
      let spc = 0
      for (let ei = 0; ei < entries.length; ei++) {
        const fc = entries[ei][0]
        const nxt = ei + 1 < entries.length ? entries[ei + 1][0] : null
        if (ci >= fc && (nxt === null || ci < nxt)) { spc = entries[ei][1]; break }
      }
      for (let k = 0; k < spc; k++) { if (si < info.sizes.length) cur += info.sizes[si]; si++ }
    }
    return offsets
  }

  let chunkOffsets = []
  // 部分 box 的子内容不是紧跟 8 字节 size/type，而是带 full-box / entry 头：
  //   stsd = size/type(8) + version/flags(4) + entry_count(4) = 16
  //   enca/mp4a = AudioSampleEntry 固定头 36 字节（实测），之后才是 esds/sinf 等子 box
  // 之前一律按 o+8 递归，导致 stsd 里的 enca 没被识别、没改成 mp4a，
  // jaudiotagger 读 stsd->mp4a->esds 拿声道数时拿不到 (noOfChannels=null) 抛 NPE，
  // 于是 tag/cover/lyric 全部写入失败（ffprobe/ffmpeg 容错强所以能解码，真机 jaudiotagger 不行）。
  const CHILD_START = { stsd: 16, enca: 36, mp4a: 36 }
  // o 始终是 box 起始（size 字段位置）；子内容起点由该 box 类型决定。
  function processTree(o, size, type) {
    const parts = []
    let p = o + (CHILD_START[type] || 8)
    const end = o + size
    while (p < end) {
      if (p + 8 > end) { parts.push(d.subarray(p, end)); break }
      const sz = u32(d, p)
      const t = strAt(d, p + 4, p + 8)
      if (sz < 8 || p + sz > end) { parts.push(d.subarray(p, end)); break }
      if (ENCRYPTED_BOXES.has(t)) { p += sz; continue }
      if (t === 'enca' || CONTAINER_BOXES.has(t)) {
        const headLen = CHILD_START[t] || 8
        // 保留 size/type + 固定头原字节；enca 的 4 字节 type 换成 mp4a
        const head = d.subarray(p, p + headLen)
        const inner = processTree(p, sz, t)
        const nt = t === 'enca' ? 'mp4a' : t
        // head 布局：[0:4]=size [4:8]=type [8:headLen]=固定头字段。
        // size 由 parts.push 里的 w32 统一写一次，newHead 只放 type + 固定头（headLen-4 字节），
        // 否则会多写 4 字节 size，导致 stsd/entry 错位、播放器与 jaudiotagger 都解析失败。
        const newHead = new Uint8Array(headLen - 4)
        newHead.set(Buffer.from(nt, 'utf8'), 0)
        newHead.set(head.subarray(8), 4)
        parts.push(w32(inner.length + headLen), newHead, inner)
        p += sz; continue
      }
      if (t === 'stco') {
        const body = concat(chunkOffsets.map(w32))
        const nb = concat([stcoHeader, body])
        parts.push(w32(nb.length + 8), Buffer.from('stco', 'utf8'), nb)
        p += sz; continue
      }
      parts.push(d.subarray(p, p + sz))
      p += sz
    }
    return concat(parts)
  }

  // 顶层 free box：jaudiotagger 写元数据时优先用 moov 与 mdat 之间的 free 空间
  // （Mp4TagWriter Option 7.1，只重写 moov）。没有它时走 Option 7.2，需要移动整个
  // mdat（本例约 9MB），真机外部存储上会失败导致 tag/cover/lyric 全部写不进去。
  const FREE_LEN = 512 * 1024
  chunkOffsets = calcOffsets(0)
  const dummyMoov = processTree(info.moov.offset, info.moov.size)
  const newMdatOffset = info.ftyp.size + dummyMoov.length + 16 + FREE_LEN
  chunkOffsets = calcOffsets(newMdatOffset)
  const cleanMoov = processTree(info.moov.offset, info.moov.size)
  const mdatData = concat(decrypted)
  const out = concat([
    d.subarray(info.ftyp.offset, info.ftyp.offset + info.ftyp.size),
    w32(cleanMoov.length + 8), Buffer.from('moov', 'utf8'), cleanMoov,
    w32(FREE_LEN), Buffer.from('free', 'utf8'), new Uint8Array(FREE_LEN - 8),
    w32(mdatData.length + 8), Buffer.from('mdat', 'utf8'), mdatData,
  ])
  return { buffer: out, extension: 'm4a', contentType: 'audio/mp4', codec: 'mp4', sampleCount: info.sizes.length }
}

export { resolveKey, decryptSpadeA }


// envelope main_url -> 真实 CDN URL
// 1) base64 解码，确认 a8000100 魔数；2) key = sha512(sha512(key_seed)+CONST64)，
// key[0:16]=AES key, key[16:32]=IV；3) AES-128-CBC NoPadding 解密，手动去 PKCS7 padding。
const URL_DECRYPT_CONST64_HEX =
  '4dd4c2e6b83162090e52b3c7a6733ba41cb2462b829ab58a196b39db57177524' +
  'f49baf7f08e8d68d26a72e37c1a95a2f1f05a51892aef2949732b62a38aadd58'

export const decryptQsUrl = (val, seedB64) => {
  if (typeof val !== 'string' || !val || val.startsWith('http')) return val
  try {
    const raw = new Uint8Array(Buffer.from(val + '='.repeat((4 - (val.length % 4)) % 4), 'base64'))
    if (raw.length < 4 || raw[0] !== 0xa8 || raw[1] !== 0x00 || raw[2] !== 0x01 || raw[3] !== 0x00) {
      return val
    }
    const seed = CryptoJS.enc.Base64.parse(seedB64 || '')
    const inner = CryptoJS.SHA512(seed)
    const d = CryptoJS.SHA512(
      CryptoJS.lib.WordArray.create([...inner.words, ...CryptoJS.enc.Hex.parse(URL_DECRYPT_CONST64_HEX).words])
    )
    const keyWord = CryptoJS.lib.WordArray.create(d.words.slice(0, 4))
    const ivWord = CryptoJS.lib.WordArray.create(d.words.slice(4, 8))
    const rawWa = CryptoJS.enc.Base64.parse(val + '='.repeat((4 - (val.length % 4)) % 4))
    const cipher = CryptoJS.lib.WordArray.create(rawWa.words.slice(1), rawWa.sigBytes - 4)
    const decWa = CryptoJS.AES.decrypt(
      CryptoJS.lib.CipherParams.create({ ciphertext: cipher }),
      keyWord,
      { iv: ivWord, mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.NoPadding }
    )
    const bytes = []
    for (let i = 0; i < decWa.sigBytes; i++) {
      bytes.push((decWa.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff)
    }
    const pad = bytes[bytes.length - 1]
    if (pad >= 1 && pad <= 16 && bytes.slice(-pad).every((b) => b === pad)) bytes.splice(-pad)
    const url = Buffer.from(bytes).toString('utf8')
    return url.startsWith('http') ? url : val
  } catch {
    return val
  }
}
