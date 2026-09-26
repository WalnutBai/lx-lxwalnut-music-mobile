import { getLogFilter } from '@/utils/debugLog'
import { sourceTestLog } from '@/utils/log'
import { probeGetRangeToFile, BROWSER_USER_AGENT } from '@/utils/urlProbe'

export interface ProbeResponse {
  response: Response
  contentLength: string | null
}

/** 探测音频文件：优先 HEAD，不支持时降级为 GET Range（落盘探测，避免整读大响应体 OOM）。 */
export const probeAudioUrl = async (url: string, sourceTag?: string): Promise<ProbeResponse> => {
  const detail = getLogFilter('source_test_detail')
  const tag = sourceTag ? `[${sourceTag}]` : '[源测试]'
  const headResponse = await fetch(url, { method: 'HEAD' })

  if (detail) {
    sourceTestLog.info(`[源测试] [probeAudioUrl] HEAD -> status=${headResponse.status} ct=${headResponse.headers.get('content-type')} cl=${headResponse.headers.get('content-length')} url=${url}`)
  }

  let response = headResponse
  let contentLength: string | null = null
  const headCl = headResponse.headers.get('content-length')
  if (headResponse.status === 405 || headResponse.status === 501 || headResponse.status === 418) {
    sourceTestLog.compact(`${tag} 首次获取 URL 失败 (status=${headResponse.status})`)
    if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] HEAD失败(${headResponse.status})，降级为GET Range请求`)

    let getResult = await probeGetRangeToFile(url)
    if (getResult) {
      if (detail) {
        sourceTestLog.info(`[源测试] [probeAudioUrl] GET   -> status=${getResult.status} ct=${getResult.headers.get('content-type')} cl=${getResult.headers.get('content-length')} cr=${getResult.headers.get('content-range')}`)
      } else {
        sourceTestLog.compact(`${tag} 重试获取 URL ${getResult.status >= 200 && getResult.status < 400 ? '成功' : '失败'} (status=${getResult.status})`)
      }
      response = {
        status: getResult.status,
        statusText: '',
        ok: getResult.status >= 200 && getResult.status < 400,
        headers: getResult.headers as unknown as Headers,
      } as Response
      // 优先用落盘探测解析出的完整大小（含文件 stat 兜底），
      // 服务器忽略 Range 且无大小头时 headers 取不到，必须用 totalBytes
      if (getResult.totalBytes > 0) {
        contentLength = String(getResult.totalBytes)
      } else {
        const contentRange = getResult.headers.get('content-range')
        contentLength =
          contentRange?.match(/\/(\d+)$/)?.[1] ?? getResult.headers.get('content-length')
      }
    }

    // 第三优先级：无 UA 探测失败后，带浏览器 UA 再试一次。
    // 部分代理/CDN（如 Meting API）对无 UA / 非浏览器 UA 的探测返回 418/403，
    // 但正常播放可用；带 UA 只能兜底，不能作为默认（网易 d1 对 UA 探测反而 403）。
    if (!getResult || getResult.status >= 400) {
      if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] 无UA探测失败，带浏览器UA重试`)
      const uaResult = await probeGetRangeToFile(url, { 'User-Agent': BROWSER_USER_AGENT })
      if (uaResult) {
        sourceTestLog.info(`[源测试] [probeAudioUrl] UA重试 -> status=${uaResult.status} ct=${uaResult.headers.get('content-type')} cl=${uaResult.headers.get('content-length')} cr=${uaResult.headers.get('content-range')}`)
        response = {
          status: uaResult.status,
          statusText: '',
          ok: uaResult.status >= 200 && uaResult.status < 400,
          headers: uaResult.headers as unknown as Headers,
        } as Response
        if (uaResult.totalBytes > 0) {
          contentLength = String(uaResult.totalBytes)
        } else {
          const contentRange = uaResult.headers.get('content-range')
          contentLength =
            contentRange?.match(/\/(\d+)$/)?.[1] ?? uaResult.headers.get('content-length')
        }
      }
    }
  } else if (
    headResponse.status >= 200 &&
    headResponse.status < 300 &&
    (!headCl || headCl === '0')
  ) {
    // 流式响应（HEAD 200 但无 Content-Length，如 mflac 解密中转 decrypt.php）：
    // HEAD 不回大小，但这类服务通常支持 Range（实测 decrypt.php：GET Range 0-0 → 206 + Content-Range 总量）。
    // 用 bytes=0-0 GET 探测拿总量。⚠️ 只信响应头（Content-Range 总量 / Content-Length），
    // 不用落盘 stat 兜底——若服务忽略 Range 全量回流，超时截断的 stat 是部分大小，会错误归类音质。
    if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] HEAD 200 无Content-Length(流式)，降级为GET Range探测`)
    const rangeProbe = async (extraHeaders: Record<string, string> = {}): Promise<string | null> => {
      const r = await probeGetRangeToFile(url, extraHeaders)
      if (!r || r.status < 200 || r.status >= 300) return null
      const cr = r.headers.get('content-range')
      const total = cr?.match(/\/(\d+)\s*$/)?.[1] ?? r.headers.get('content-length')
      return total ?? null
    }
    contentLength = await rangeProbe()
    if (!contentLength) {
      if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] 无UA Range探测失败，带浏览器UA重试`)
      contentLength = await rangeProbe({ 'User-Agent': BROWSER_USER_AGENT })
    }
    if (detail) {
      sourceTestLog.info(`[源测试] [probeAudioUrl] Range兜底 -> ${contentLength ? `total=${contentLength}` : '仍无大小'} url=${url}`)
    } else {
      sourceTestLog.compact(`${tag} 流式响应Range探测${contentLength ? '成功' : '失败'}${contentLength ? ` (total=${contentLength})` : ''}`)
    }
  } else if (!detail) {
    sourceTestLog.compact(`${tag} 获取 URL ${headResponse.status >= 200 && headResponse.status < 400 ? '成功' : '失败'}`)
  }

  if (!contentLength) {
    const contentRange = response.headers.get('content-range')
    contentLength =
      contentRange?.match(/\/(\d+)$/)?.[1] ?? response.headers.get('content-length')
  }
  return { response, contentLength }
}

const CONTENT_TYPE_MAP: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/x-m4a': 'm4a',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/opus': 'opus',
  'audio/x-mpeg': 'mp3',
  'application/octet-stream': '',
  'audio/x-ogg': 'ogg',
}

/** 从 Content-Type 头解析音频扩展名 */
export const getContentTypeExt = (contentType: string | null): string => {
  return CONTENT_TYPE_MAP[contentType || ''] || ''
}

/** 从 Content-Disposition 头解析真实文件名（最准确） */
export const getRealFileName = (contentDisposition: string | null): string => {
  if (!contentDisposition) return ''
  const filenameMatch = contentDisposition.match(/filename[*]?=(?:UTF-8''|")?([^";\s]+)/i)
  if (!filenameMatch) return ''
  try {
    return decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
  } catch {
    return filenameMatch[1].replace(/"/g, '')
  }
}
