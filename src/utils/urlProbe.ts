import RNFetchBlob from 'rn-fetch-blob'

export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'

export interface FileProbeResult {
  status: number
  headers: { get: (name: string) => string | null }
  totalBytes: number
}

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
