/**
 * 极简 ZIP 工具 — 不依赖任何第三方库
 * 仅支持 STORED（无压缩）模式，用于主题导入/导出
 * 使用 Uint8Array 处理二进制数据，避免字符串编码问题
 */

// CRC-32 查找表
const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c
  }
  return table
})()

// 计算 Uint8Array 的 CRC-32
const crc32 = (data: Uint8Array): number => {
  let crc = 0xFFFFFFFF
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xFF] ^ (crc >>> 8)
  }
  return (crc ^ 0xFFFFFFFF) >>> 0
}

// base64 字符表
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// base64 字符对应的字节值表（uint8ToBase64 输出用）
const B64_BYTES = (() => {
  const table = new Uint8Array(64)
  for (let i = 0; i < 64; i++) table[i] = B64_CHARS.charCodeAt(i)
  return table
})()

// base64 字符 → 6bit 值的查找表（base64ToUint8 用，模块级只建一次 ——
// 以前每次调用都重建 128 长度数组 + 3 个填充循环，图片逐张解码时是白做的开销）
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

// String.fromCharCode.apply 单次调用的安全参数上限
const FROM_CHAR_CODE_CHUNK = 0x8000

/**
 * Uint8Array → base64 字符串
 *
 * ⚠️ 性能关键路径（WebDAV 同步的 themes.zip / images.zip 都走这里）：
 * 以前是逐 3 字节往结果字符串 += 4 个字符 —— 几 MB 的 zip 就是几百万次字符串拼接，
 * Hermes 上能把 JS 线程冻结几十秒（同步期间整个界面卡死）。现在先把 base64 写进
 * Uint8Array（纯数字运算），最后分块 String.fromCharCode 一次性转字符串。
 */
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
      String.fromCharCode.apply(null, out.subarray(i, Math.min(i + FROM_CHAR_CODE_CHUNK, outLen)) as unknown as number[])
    )
  }
  return chunks.join('')
}

/**
 * base64 字符串 → Uint8Array
 * 主循环仍是逐字符解码（输出直接写 Uint8Array，无字符串拼接），
 * 查找表已提到模块级。
 */
export const base64ToUint8 = (b64: string): Uint8Array => {
  // 计算输出长度
  let outLen = 0
  for (let i = 0; i < b64.length; i++) {
    const code = b64.charCodeAt(i)
    if (code === 61) break // '='
    if (code < 128 && B64_LOOKUP[code] >= 0) outLen++
  }
  outLen = Math.floor(outLen * 3 / 4)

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
      result[pos++] = (accum >>> bits) & 0xFF
    }
  }
  return result
}

/**
 * 字符串 → Uint8Array（UTF-8 编码）
 */
const strToUint8 = (str: string): Uint8Array => {
  const bytes: number[] = []
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    if (c < 0x80) {
      bytes.push(c)
    } else if (c < 0x800) {
      bytes.push(0xC0 | (c >> 6))
      bytes.push(0x80 | (c & 0x3F))
    } else if (c < 0xD800 || c >= 0xE000) {
      bytes.push(0xE0 | (c >> 12))
      bytes.push(0x80 | ((c >> 6) & 0x3F))
      bytes.push(0x80 | (c & 0x3F))
    } else {
      // surrogate pair
      i++
      const c2 = str.charCodeAt(i)
      const cp = 0x10000 + (((c & 0x3FF) << 10) | (c2 & 0x3FF))
      bytes.push(0xF0 | (cp >> 18))
      bytes.push(0x80 | ((cp >> 12) & 0x3F))
      bytes.push(0x80 | ((cp >> 6) & 0x3F))
      bytes.push(0x80 | (cp & 0x3F))
    }
  }
  return new Uint8Array(bytes)
}

/**
 * Uint8Array → 字符串（UTF-8 解码）
 */
const uint8ToStr = (bytes: Uint8Array): string => {
  let result = ''
  let i = 0
  while (i < bytes.length) {
    const b = bytes[i]
    if (b < 0x80) {
      result += String.fromCharCode(b)
      i++
    } else if (b < 0xC0) {
      // 无效字节，跳过
      i++
    } else if (b < 0xE0) {
      const c = ((b & 0x1F) << 6) | (bytes[i + 1] & 0x3F)
      result += String.fromCharCode(c)
      i += 2
    } else if (b < 0xF0) {
      const c = ((b & 0x0F) << 12) | ((bytes[i + 1] & 0x3F) << 6) | (bytes[i + 2] & 0x3F)
      result += String.fromCharCode(c)
      i += 3
    } else {
      const cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3F) << 12) | ((bytes[i + 2] & 0x3F) << 6) | (bytes[i + 3] & 0x3F)
      const adj = cp - 0x10000
      result += String.fromCharCode(0xD800 | (adj >> 10), 0xDC00 | (adj & 0x3FF))
      i += 4
    }
  }
  return result
}

// 写入小端 16 位整数到 Uint8Array
const writeU16 = (arr: Uint8Array, offset: number, val: number) => {
  arr[offset] = val & 0xFF
  arr[offset + 1] = (val >>> 8) & 0xFF
}

// 写入小端 32 位整数到 Uint8Array
const writeU32 = (arr: Uint8Array, offset: number, val: number) => {
  arr[offset] = val & 0xFF
  arr[offset + 1] = (val >>> 8) & 0xFF
  arr[offset + 2] = (val >>> 16) & 0xFF
  arr[offset + 3] = (val >>> 24) & 0xFF
}

interface ZipFileData {
  name: string
  data: Uint8Array
}

/**
 * 创建 ZIP 文件（STORED 无压缩模式），返回原始字节。
 *
 * ⚠️ 性能关键路径（WebDAV 同步 themes.zip / images.zip、本地备份、主题导出都走这里）：
 * 以前先把整个 zip 缓冲 `Array.from` 成普通 JS number 数组（几 MB = 几百万个 boxed 元素，
 * 内存与 GC 都是灾难），所有写入都在这个数组上做、最后再逐字节复制回 Uint8Array。
 * 现在直接在 Uint8Array 上写，文件数据用 `buffer.set` 整块拷贝。
 */
export const createZipBytes = (files: { name: string; data: string | Uint8Array }[]): Uint8Array => {
  // 准备文件数据（全部转为 Uint8Array）
  const zipFiles: ZipFileData[] = files.map((f) => ({
    name: f.name,
    data: f.data instanceof Uint8Array ? f.data : strToUint8(f.data),
  }))

  // 计算总大小
  let totalSize = 0
  const entries: { nameBytes: Uint8Array; data: Uint8Array; offset: number; crc: number; size: number }[] = []

  for (const file of zipFiles) {
    const nameBytes = strToUint8(file.name)
    const crc = crc32(file.data)
    const size = file.data.length
    entries.push({ nameBytes, data: file.data, offset: totalSize, crc, size })
    totalSize += 30 + nameBytes.length + size
  }

  // 计算中央目录大小
  let centralDirSize = 0
  for (const entry of entries) {
    centralDirSize += 46 + entry.nameBytes.length
  }

  const eocdSize = 22
  const finalSize = totalSize + centralDirSize + eocdSize
  const buffer = new Uint8Array(finalSize)

  // 写入本地文件头 + 文件数据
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

    // 文件名 + 文件数据（整块拷贝，不再逐字节循环）
    buffer.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
    buffer.set(entry.data, pos)
    pos += entry.data.length
  }

  // 写入中央目录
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

    // 文件名
    buffer.set(entry.nameBytes, pos)
    pos += entry.nameBytes.length
  }

  const centralDirEnd = pos

  // 写入 EOCD (22 bytes)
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

/**
 * 创建 ZIP 文件（返回 base64 字符串）—— API 保持不变（主题导入导出等既有调用点）。
 * WebDAV 同步路径请直接用 {@link createZipBytes}，避免 base64 ↔ 字节的双重往返。
 */
export const createZip = (files: { name: string; data: string | Uint8Array }[]): string => {
  return uint8ToBase64(createZipBytes(files))
}

/**
 * 解析 ZIP 文件（输入 base64 字符串，输出文件列表）
 */
export const parseZip = (zipBase64: string): { name: string; data: Uint8Array; dataStr: string }[] => {
  const bytes = base64ToUint8(zipBase64)
  const files: { name: string; data: Uint8Array; dataStr: string }[] = []
  let pos = 0

  const readU16 = (offset: number): number => bytes[offset] | (bytes[offset + 1] << 8)
  const readU32 = (offset: number): number =>
    (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0

  // 遍历本地文件头
  while (pos < bytes.length - 4) {
    const sig = readU32(pos)

    if (sig === 0x06054b50) {
      // 到达 EOCD，停止
      break
    }

    if (sig !== 0x04034b50) {
      // 不是 local file header，可能是 central directory，停止
      break
    }

    // 读取 local file header
    const flags = readU16(pos + 6)
    const method = readU16(pos + 8)
    const compressedSize = readU32(pos + 18)
    const uncompressedSize = readU32(pos + 22)
    const nameLen = readU16(pos + 26)
    const extraLen = readU16(pos + 28)

    // 读取文件名
    const nameBytes = bytes.subarray(pos + 30, pos + 30 + nameLen)
    const name = uint8ToStr(nameBytes)

    const dataStart = pos + 30 + nameLen + extraLen
    let actualSize = method === 0 ? uncompressedSize : compressedSize

    if (method === 0) {
      // STORED 模式：直接读取文件数据
      const fileData = bytes.subarray(dataStart, dataStart + actualSize)
      files.push({
        name,
        data: fileData,
        // 惰性解码：所有调用方只对元数据 json（themes.json/manifest.json/theme.json）读 dataStr，
        // 图片等二进制文件只读 data。若在这里同步解码每个文件，下载大 images.zip 时
        // 会对每张图片逐字节做字符串拼接，把 JS 线程冻结数秒（上传侧已修，这里是下载侧同源问题）
        get dataStr() {
          return uint8ToStr(fileData)
        },
      })
    }

    // 移动到下一个条目
    pos = dataStart + compressedSize
    if ((flags & 0x08) === 0x08) {
      // 跳过数据描述符
      pos += 12
    }
  }

  return files
}
