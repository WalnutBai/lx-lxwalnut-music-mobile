import RNFetchBlob from 'rn-fetch-blob'

/** 浏览器 UA：用于第三优先级探测尝试（部分代理/CDN 对无 UA 或非浏览器 UA 的探测返回 418/403） */
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'

export interface FileProbeResult {
  /** HTTP 状态码 */
  status: number
  /** 响应头（兼容 fetch Headers 的 get 方法） */
  headers: { get: (name: string) => string | null }
  /** 完整文件大小（字节）：优先 Content-Range 总量，其次 Content-Length，最后临时文件实际大小 */
  totalBytes: number
}

/**
 * 用 RNFetchBlob 将 GET Range 响应落盘到临时文件，避免 RN 内置 fetch 整读大响应体导致 OOM。
 *
 * 适用场景：HEAD 请求失败后降级为 GET Range: bytes=0-0 的探测请求。
 * 部分 CDN 会忽略 Range 头、直接返回完整文件（可达几十 MB），此时 RN 内置 fetch
 * （NetworkingModule.onResponse -> BlobModule -> ResponseBody.bytes()）会把整个响应体
 * 一次性读入内存，触发 OutOfMemoryError 崩溃。
 * 本函数改为落盘方式：响应体写入临时文件（占磁盘不占内存），探测完毕后删除。
 *
 * @param url 探测 URL
 * @param extraHeaders 附加请求头（默认仅带 Range: bytes=0-0，不带 UA；
 *                     网易 d1 CDN 实测对 Mozilla/5.0 UA 的请求返回 403，默认无 UA 放行）
 * @param timeout 超时（毫秒）
 * @returns 探测结果；网络错误或超时返回 null
 */
export const probeGetRangeToFile = async (
  url: string,
  extraHeaders: Record<string, string> = {},
  timeout = 10000,
): Promise<FileProbeResult | null> => {
  const tempPath = `${RNFetchBlob.fs.dirs.CacheDir}/lx_url_probe_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2)}.tmp`
  try {
    const resp = await RNFetchBlob.config({
      path: tempPath,
      fileCache: true,
      timeout,
    }).fetch('GET', url, {
      Range: 'bytes=0-0',
      ...extraHeaders,
    })
    const info = resp.info()
    const rawHeaders: Record<string, string> = info.headers || {}
    const headerGet = (name: string): string | null => {
      const key = Object.keys(rawHeaders).find((k) => k.toLowerCase() === name.toLowerCase())
      return key ? rawHeaders[key] : null
    }

    let totalBytes = 0
    const contentRange = headerGet('content-range')
    const rangeTotal = contentRange?.match(/\/(\d+)\s*$/)?.[1]
    if (rangeTotal) {
      totalBytes = parseInt(rangeTotal)
    }
    if (!totalBytes) {
      const cl = headerGet('content-length')
      if (cl) totalBytes = parseInt(cl)
    }
    if (!totalBytes) {
      // 服务器忽略 Range 且无大小头时，用落盘文件实际大小兜底
      try {
        const stat = await RNFetchBlob.fs.stat(tempPath)
        totalBytes = stat.size
      } catch {
        /* ignore */
      }
    }

    return { status: info.status, headers: { get: headerGet }, totalBytes }
  } catch {
    return null
  } finally {
    try {
      await RNFetchBlob.fs.unlink(tempPath)
    } catch {
      /* ignore */
    }
  }
}
