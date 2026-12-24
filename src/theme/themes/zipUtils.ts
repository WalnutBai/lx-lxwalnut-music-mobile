const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c
  }
  return table
})()

const crc32 = (data: Uint8Array): number => {
  let crc = 0xffffffff
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

const B64_BYTES = (() => {
  const table = new Uint8Array(64)
  for (let i = 0; i < 64; i++) table[i] = B64_CHARS.charCodeAt(i)
  return table
})()

const B64_LOOKUP = (() => {
  const lookup = new Int8Array(128).fill(-1)
  for (let i = 0; i < 26; i++) {
    lookup[65 + i] = i
    lookup[97 + i] = i + 26
  }
  for (let i = 0; i < 10; i++) lookup[48 + i] = i + 52
  lookup[43] = 62
  lookup[47] = 63
  return lookup
})()

const FROM_CHAR_CODE_CHUNK = 0x8000

export const uint8ToBase64 = (bytes: Uint8Array): string => {
  const len = bytes.length
  const outLen = Math.ceil(len / 3) * 4
  const out = new Uint8Array(outLen)
  let pos = 0
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i]
    const b1 = i + 1 < len ? bytes[i + 1] : 0
    const b2 = i + 2 < len ? bytes[i + 2] : 0
    out[pos++] = B64_BYTES[b0 >> 2]
    out[pos++] = B64_BYTES[((b0 & 3) << 4) | (b1 >> 4)]
    out[pos++] = i + 1 < len ? B64_BYTES[((b1 & 15) << 2) | (b2 >> 6)] : 61 // '='
    out[pos++] = i + 2 < len ? B64_BYTES[b2 & 63] : 61
  }
  const chunks: string[] = []
  for (let i = 0; i < outLen; i += FROM_CHAR_CODE_CHUNK) {
    chunks.push(
      String.fromCharCode.apply(
        null,
        out.subarray(i, Math.min(i + FROM_CHAR_CODE_CHUNK, outLen)) as unknown as number[]
      )
    )
  }
  return chunks.join('')
}

export const base64ToUint8 = (b64: string): Uint8Array => {
  let outLen = 0
  for (let i = 0; i < b64.length; i++) {
    const code = b64.charCodeAt(i)
    if (code === 61) break // '='
    if (code < 128 && B64_LOOKUP[code] >= 0) outLen++
  }
  outLen = Math.floor((outLen * 3) / 4)

  const result = new Uint8Array(outLen)
  let pos = 0
  let bits = 0
  let accum = 0
  for (let i = 0; i < b64.length; i++) {
    const code = b64.charCodeAt(i)
    if (code === 61) break // '='
    if (code >= 128) continue
    const val = B64_LOOKUP[code]
    if (val < 0) continue
    accum = (accum << 6) | val
    bits += 6
    if (bits >= 8) {
      bits -= 8
      result[pos++] = (accum >>> bits) & 0xff
    }
  }
  return result
}

const strToUint8 = (str: string): Uint8Array => {
  const bytes: number[] = []
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    if (c < 0x80) {
      bytes.push(c)
    } else if (c < 0x800) {
      bytes.push(0xc0 | (c >> 6))
      bytes.push(0x80 | (c & 0x3f))
    } else if (c < 0xd800 || c >= 0xe000) {
      bytes.push(0xe0 | (c >> 12))
      bytes.push(0x80 | ((c >> 6) & 0x3f))
      bytes.push(0x80 | (c & 0x3f))
    } else {
      // surrogate pair
      i++
      const c2 = str.charCodeAt(i)
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff))
      bytes.push(0xf0 | (cp >> 18))
      bytes.push(0x80 | ((cp >> 12) & 0x3f))
      bytes.push(0x80 | ((cp >> 6) & 0x3f))
      bytes.push(0x80 | (cp & 0x3f))
    }
  }
  return new Uint8Array(bytes)
}

const uint8ToStr = (bytes: Uint8Array): string => {
  let result = ''
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i]
    if (b < 0x80) {
      result += String.fromCharCode(b)
      i++
    } else if (b < 0xc0) {
      i++
    } else if (b < 0xe0) {
      const c = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f)
      result += String.fromCharCode(c)
      i += 2
    } else if (b < 0xf0) {
      const c = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f)
      result += String.fromCharCode(c)
      i += 3
    } else {
      const cp =
        ((b & 0x07) << 18) |
        ((bytes[i + 1] & 0x3f) << 12) |
        ((bytes[i + 2] & 0x3f) << 6) |
        (bytes[i + 3] & 0x3f)
      const adj = cp - 0x10000
      result += String.fromCharCode(0xd800 | (adj >> 10), 0xdc00 | (adj & 0x3ff))
      i += 4
    }
  }
  return result
}

const writeU16 = (arr: Uint8Array, offset: number, val: number) => {
  arr[offset] = val & 0xff
  arr[offset + 1] = (val >>> 8) & 0xff
}

const writeU32 = (arr: Uint8Array, offset: number, val: number) => {
  arr[offset] = val & 0xff
  arr[offset + 1] = (val >>> 8) & 0xff
  arr[offset + 2] = (val >>> 16) & 0xff
  arr[offset + 3] = (val >>> 24) & 0xff
}

interface ZipFileData {
  name: string
  data: Uint8Array
}

export const createZipBytes = (
  files: { name: string; data: string | Uint8Array }[]
): Uint8Array => {
  const zipFiles: ZipFileData[] = files.map((f) => ({
    name: f.name,
    data: f.data instanceof Uint8Array ? f.data : strToUint8(f.data),
  }))

  let totalSize = 0
  const entries: {
    nameBytes: Uint8Array
    data: Uint8Array
    offset: number
    crc: number
    size: number
  }[] = []

  for (const file of zipFiles) {
    const nameBytes = strToUint8(file.name)
    const crc = crc32(file.data)
    const size = file.data.length
    entries.push({ nameBytes, data: file.data, offset: totalSize, crc, size })
    totalSize += 30 + nameBytes.length + size
  }

  let centralDirSize = 0
  for (const entry of entries) {
    centralDirSize += 46 + entry.nameBytes.length
  }

  const eocdSize = 22
  const finalSize = totalSize + centralDirSize + eocdSize
  const buffer = new Uint8Array(finalSize)

  let pos = 0
  for (const entry of entries) {
    // Local File Header (30 bytes)
    writeU32(buffer, pos, 0x04034b50) // signature
    writeU16(buffer, pos + 4, 20) // version needed
    writeU16(buffer, pos + 6, 0) // flags
    writeU16(buffer, pos + 8, 0) // compression: stored
    writeU16(buffer, pos + 10, 0) // mod time
    writeU16(buffer, pos + 12, 0) // mod date
    writeU32(buffer, pos + 14, entry.crc) // CRC-32
    writeU32(buffer, pos + 18, entry.size) // compressed size
    writeU32(buffer, pos + 22, entry.size) // uncompressed size
    writeU16(buffer, pos + 26, entry.nameBytes.length) // filename length
    writeU16(buffer, pos + 28, 0) // extra field length
    pos += 30

    buffer.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
    buffer.set(entry.data, pos)
    pos += entry.data.length
  }

  const centralDirStart = pos
  for (const entry of entries) {
    // Central Directory File Header (46 bytes)
    writeU32(buffer, pos, 0x02014b50) // signature
    writeU16(buffer, pos + 4, 20) // version made by
    writeU16(buffer, pos + 6, 20) // version needed
    writeU16(buffer, pos + 8, 0) // flags
    writeU16(buffer, pos + 10, 0) // compression: stored
    writeU16(buffer, pos + 12, 0) // mod time
    writeU16(buffer, pos + 14, 0) // mod date
    writeU32(buffer, pos + 16, entry.crc) // CRC-32
    writeU32(buffer, pos + 20, entry.size) // compressed size
    writeU32(buffer, pos + 24, entry.size) // uncompressed size
    writeU16(buffer, pos + 28, entry.nameBytes.length) // filename length
    writeU16(buffer, pos + 30, 0) // extra field length
    writeU16(buffer, pos + 32, 0) // file comment length
    writeU16(buffer, pos + 34, 0) // disk number start
    writeU16(buffer, pos + 36, 0) // internal file attributes
    writeU32(buffer, pos + 38, 0) // external file attributes
    writeU32(buffer, pos + 42, entry.offset) // relative offset of local header
    pos += 46

    buffer.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
  }

  const centralDirEnd = pos

  writeU32(buffer, pos, 0x06054b50) // signature
  writeU16(buffer, pos + 4, 0) // disk number
  writeU16(buffer, pos + 6, 0) // disk number with central directory
  writeU16(buffer, pos + 8, entries.length) // number of entries on this disk
  writeU16(buffer, pos + 10, entries.length) // total number of entries
  writeU32(buffer, pos + 12, centralDirEnd - centralDirStart) // size of central directory
  writeU32(buffer, pos + 16, centralDirStart) // offset of central directory
  writeU16(buffer, pos + 20, 0) // comment length

  return buffer
}

export const createZip = (files: { name: string; data: string | Uint8Array }[]): string => {
  return uint8ToBase64(createZipBytes(files))
}

export const parseZip = (
  zipBase64: string, strict = false
): { name: string; data: Uint8Array; dataStr: string }[] => {
  const bytes = base64ToUint8(zipBase64)
  const files: { name: string; data: Uint8Array; dataStr: string }[] = []
  let pos = 0
  const offsets = new Map<number, { name: string; crc: number; size: number }>()
  const names = new Set<string>()
  const invalid = () => { throw new Error('资源 ZIP 损坏或格式不受支持') }

  const readU16 = (offset: number): number => bytes[offset] | (bytes[offset + 1] << 8)
  const readU32 = (offset: number): number =>
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0

  while (pos < bytes.length - 4) {
    const sig = readU32(pos)

    if (sig === 0x06054b50) {
      break
    }

    if (sig !== 0x04034b50) {
      break
    }

    if (strict && pos + 30 > bytes.length) invalid()
    const flags = readU16(pos + 6)
    const method = readU16(pos + 8)
    const compressedSize = readU32(pos + 18)
    const uncompressedSize = readU32(pos + 22)
    const nameLen = readU16(pos + 26)
    const extraLen = readU16(pos + 28)

    const nameBytes = bytes.subarray(pos + 30, pos + 30 + nameLen)
    const name = uint8ToStr(nameBytes)

    const dataStart = pos + 30 + nameLen + extraLen
    const actualSize = method === 0 ? uncompressedSize : compressedSize

    if (strict && (method !== 0 || flags & 0x09 || compressedSize !== uncompressedSize ||
        dataStart + compressedSize > bytes.length || !name || names.has(name))) invalid()
    if (method === 0) {
      const fileData = bytes.subarray(dataStart, dataStart + actualSize)
      if (strict) {
        const crc = readU32(pos + 14)
        if (crc32(fileData) !== crc) invalid()
        offsets.set(pos, { name, crc, size: actualSize })
        names.add(name)
      }
      files.push({
        name,
        data: fileData,
        get dataStr() {
          return uint8ToStr(fileData)
        },
      })
    }

    pos = dataStart + compressedSize
    if ((flags & 0x08) === 0x08) {
      pos += 12
    }
  }

  if (strict) {
    const centralStart = pos
    let count = 0
    while (pos + 46 <= bytes.length && readU32(pos) === 0x02014b50) {
      const nameLen = readU16(pos + 28)
      const next = pos + 46 + nameLen + readU16(pos + 30) + readU16(pos + 32)
      const offset = readU32(pos + 42)
      const local = offsets.get(offset)
      const name = uint8ToStr(bytes.subarray(pos + 46, pos + 46 + nameLen))
      if (next > bytes.length || !local || local.name !== name || local.crc !== readU32(pos + 16) ||
          local.size !== readU32(pos + 20) || local.size !== readU32(pos + 24)) invalid()
      offsets.delete(offset)
      count++
      pos = next
    }
    if (pos + 22 > bytes.length || readU32(pos) !== 0x06054b50 || offsets.size ||
        readU16(pos + 4) || readU16(pos + 6) || count !== readU16(pos + 8) ||
        count !== readU16(pos + 10) || pos - centralStart !== readU32(pos + 12) ||
        readU32(pos + 16) !== centralStart || pos + 22 + readU16(pos + 20) !== bytes.length) invalid()
  }
  return files
}
