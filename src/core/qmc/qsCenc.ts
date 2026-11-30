import RNFetchBlob from 'rn-fetch-blob'
import {
  resolveKey,
  decryptAudioAsync,
} from '@/utils/qsCencDecrypt'
import { log } from '@/utils/log'
import { registerCencStreamUrl } from './index'

// 汽水 CENC 加密档（hi_res / spatial）的播放链路：
// 音源插件对加密档返回的是「密文 VOD 直链 + spade_a」，而不是可播音频。
// VOD 直链里的音频帧是 CENC(AES-CTR) 密文，直接交给播放器会 Error decoding。
// 这里下载密文 -> 用 spade_a 解出 AES key -> 逐样本解密并重建 MP4/FLAC ->
// 写缓存临时文件 -> 返回 file:// 给播放器。
//
// 解密算法 1:1 复刻 qishui_decrypt.dart（见 src/utils/qsCencDecrypt.js）。

export interface QsCencMeta {
  spade_a: string
  format?: string
  kid?: string
  headers?: Record<string, string>
}

const cache = new Map<string, string>()
// 原生流式解密会话缓存：url+key -> http://127.0.0.1:<port>/qscenc/<token>.m4a
const streamCache = new Map<string, string>()
// 同一密文的并发请求（播放 + 下载几乎同时触发）共享同一个解密 Promise，
// 避免对同一首歌下载两次、解密两次（真机上一次解密数十秒，重复一次体感直接卡死）。
const inflight = new Map<string, Promise<string>>()
const CACHE_MAX = 60

const pickString = (...values: unknown[]): string => {
  for (const v of values) {
    if (typeof v === 'string' && v.trim()) return v.trim()
  }
  return ''
}

const safeKey = (value: string): string => value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)

// VOD 直链通常需要特定的 UA/Referer 才能取流，流式注册时透传给原生层
const pickCencHeaders = (meta?: QsCencMeta | null): Record<string, string> => {
  const h = meta?.headers || {}
  return {
    'User-Agent':
      h['User-Agent'] ||
      h['user-agent'] ||
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    Referer: h.Referer || h.referer || 'https://music.douyin.com/',
  }
}

/**
 * 把一个带 spade_a 的汽水加密直链解析成可播放的本地文件 URL。
 * 没有 spade_a 时原样返回 url（明文档 / 非汽水档）。
 */
export const resolveQsCencUrl = async (
  url: string,
  meta: QsCencMeta | undefined | null
): Promise<string> => {
  if (!url || !/^https?:\/\//i.test(url)) return url
  const spadeA = pickString(meta?.spade_a)
  if (!spadeA) return url

  const cacheKey = `${safeKey(url)}|${safeKey(spadeA)}`

  // 优先用原生 CENC 流式解密（边下边解，首帧无需等整首下载完，不占 Hermes 线程）。
  // 这是解决真机「解密慢/自动降级」的根本方案；原生不可用或失败时回退到本地全量解密。
  try {
    const key = resolveKey({ spadeA })
    let cekHex = ''
    for (let i = 0; i < key.length; i++) cekHex += key[i].toString(16).padStart(2, '0')
    const cachedStream = streamCache.get(cacheKey)
    if (cachedStream) {
      log.warn('[QS][cenc] 复用流式解密会话 ' + cacheKey.slice(0, 12))
      return cachedStream
    }
    const headers = pickCencHeaders(meta)
    const streamUrl = await registerCencStreamUrl(url, cekHex, headers)
    if (streamUrl) {
      streamCache.set(cacheKey, streamUrl)
      if (streamCache.size > CACHE_MAX) {
        const oldest = streamCache.keys().next().value
        if (oldest) streamCache.delete(oldest)
      }
      log.warn('[QS][cenc] 流式解密会话已注册 ' + cacheKey.slice(0, 12))
      return streamUrl
    }
    log.warn('[QS][cenc] 原生流式不可用，回退本地全量解密')
  } catch (err: any) {
    log.warn('[QS][cenc] 流式注册失败，回退本地全量解密 reason=' + (err?.message || 'unknown'))
  }

  // 同一密文 + 同一 key 复用已解密的临时文件，避免重复下载解密
  const cached = cache.get(cacheKey)
  if (cached) {
    try {
      if (await RNFetchBlob.fs.exists(cached)) return `file://${cached}`
    } catch {
      cache.delete(cacheKey)
    }
  }

  // 已有相同 key 的解密在进行中：直接复用，不重复下载解密。
  const pending = inflight.get(cacheKey)
  if (pending) return pending

  const task = (async () => {
  const key = resolveKey({ spadeA })
  const cacheDir = RNFetchBlob.fs.dirs.CacheDir
  const nonce = `${Date.now()}_${Math.random().toString(36).slice(2)}`
  const encPath = `${cacheDir}/qs_cenc_enc_${nonce}.bin`
  const fmt = pickString(meta?.format).toLowerCase()
  const fallbackExt = fmt === 'flac' ? 'flac' : 'm4a'
  const decPath = `${cacheDir}/qs_cenc_dec_${nonce}.${fallbackExt}`
  const headers = meta?.headers || {
    'User-Agent':
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    Referer: 'https://music.douyin.com/',
  }

  try {
    const t0 = Date.now()
    // 下载必须带超时：VOD 直链偶发挂起，不能让 getMusicUrl 永久等待而卡死播放界面。
    const res = await RNFetchBlob.config({
      path: encPath,
      fileCache: false,
      timeout: 20_000,
    }).fetch('GET', url, headers)
    log.warn(`[QS][cenc] 密文下载完成 ms=${Date.now() - t0} path=${encPath}`)

    const encBuf = await RNFetchBlob.fs.readFile(res.path(), 'base64')
    const raw = new Uint8Array(Buffer.from(encBuf, 'base64'))
    log.warn(`[QS][cenc] 密文读入完成 bytes=${raw.length} ms=${Date.now() - t0}`)

    // 异步分块解密：每 400 个样本让出主线程一次，Hermes 上 UI 不会被长任务冻结。
    let lastTick = 0
    const result = await decryptAudioAsync(
      raw,
      key,
      () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      (done, total) => {
        if (Date.now() - lastTick >= 1500 || done === total) {
          lastTick = Date.now()
          log.warn(`[QS][cenc] 解密进度 ${done}/${total} ms=${Date.now() - t0}`)
        }
      }
    )
    log.warn(`[QS][cenc] 解密完成 ms=${Date.now() - t0} ext=${result.extension}`)

    const realExt = result.extension || fallbackExt
    const finalPath = `${cacheDir}/qs_cenc_dec_${nonce}.${realExt}`
    await RNFetchBlob.fs.writeFile(finalPath, Buffer.from(result.buffer).toString('base64'), 'base64')
    await RNFetchBlob.fs.unlink(encPath).catch(() => {})
    log.warn(`[QS][cenc] 写入完成 ms=${Date.now() - t0} path=${finalPath}`)

    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest) {
        const oldPath = cache.get(oldest)
        cache.delete(oldest)
        if (oldPath) RNFetchBlob.fs.unlink(oldPath).catch(() => {})
      }
    }
    cache.set(cacheKey, finalPath)
    return `file://${finalPath}`
  } catch (err) {
    await RNFetchBlob.fs.unlink(encPath).catch(() => {})
    await RNFetchBlob.fs.unlink(decPath).catch(() => {})
    throw err
  }
  })()
  inflight.set(cacheKey, task)
  try {
    return await task
  } finally {
    inflight.delete(cacheKey)
  }
}

/** 从插件/音源返回的任意结果对象里提取汽水 CENC 元数据 */
export const extractQsCencMeta = (data: unknown): QsCencMeta | null => {
  if (!data || typeof data !== 'object') return null
  const root = data as Record<string, any>
  const nested =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, any>) : null
  const spadeA = pickString(
    root.spade_a,
    root.spadeA,
    nested?.spade_a,
    nested?.spadeA
  )
  if (!spadeA) return null
  return {
    spade_a: spadeA,
    format: pickString(root.format, nested?.format),
    kid: pickString(root.kid, nested?.kid),
  }
}
