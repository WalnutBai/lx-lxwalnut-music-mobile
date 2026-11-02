import { getLogFilter } from '@/utils/debugLog'
import { sourceTestLog } from '@/utils/log'
import { probeGetRangeToFile, BROWSER_USER_AGENT } from '@/utils/urlProbe'

export interface ProbeResponse {
  response: Response
  contentLength: string | null
}

const HEAD_TIMEOUT_MS = 10 * 1000

export const probeAudioUrl = async (url: string, sourceTag?: string): Promise<ProbeResponse> => {
  const detail = getLogFilter('source_test_detail')
  const tag = sourceTag ? `[${sourceTag}]` : '[源测试]'
  const headController = new AbortController()
  const headTimer = setTimeout(() => headController.abort(), HEAD_TIMEOUT_MS)
  let headResponse: Response
  try {
    headResponse = await fetch(url, { method: 'HEAD', signal: headController.signal })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    sourceTestLog.event(
      `${tag} 首次获取 URL 失败 (${message.includes('abort') ? '超时' : '网络错误'})`,
      `${tag} 首次获取 URL 失败`
    )
    throw new Error(`音频探测失败: ${message}`)
  } finally {
    clearTimeout(headTimer)
  }

  if (detail) {
    sourceTestLog.info(
      `[源测试] [probeAudioUrl] HEAD -> status=${headResponse.status} ct=${headResponse.headers.get('content-type')} cl=${headResponse.headers.get('content-length')} url=${url}`
    )
  }

  let response = headResponse
  let contentLength: string | null = null
  const headCl = headResponse.headers.get('content-length')
  if (headResponse.status === 405 || headResponse.status === 501 || headResponse.status === 418) {
    sourceTestLog.compact(`${tag} 首次获取 URL 失败 (status=${headResponse.status})`)
    if (detail)
      sourceTestLog.info(
        `[源测试] [probeAudioUrl] HEAD失败(${headResponse.status})，降级为GET Range请求`
      )

    let getResult = await probeGetRangeToFile(url)
    if (getResult) {
      if (detail) {
        sourceTestLog.info(
          `[源测试] [probeAudioUrl] GET   -> status=${getResult.status} ct=${getResult.headers.get('content-type')} cl=${getResult.headers.get('content-length')} cr=${getResult.headers.get('content-range')}`
        )
      } else {
        sourceTestLog.compact(
          `${tag} 重试获取 URL ${getResult.status >= 200 && getResult.status < 400 ? '成功' : '失败'} (status=${getResult.status})`
        )
      }
      response = {
        status: getResult.status,
        statusText: '',
        ok: getResult.status >= 200 && getResult.status < 400,
        headers: getResult.headers as unknown as Headers,
      } as Response
      if (getResult.totalBytes > 0) {
        contentLength = String(getResult.totalBytes)
      } else {
        const contentRange = getResult.headers.get('content-range')
        contentLength =
          contentRange?.match(/\/(\d+)$/)?.[1] ?? getResult.headers.get('content-length')
      }
    }

    if (!getResult || getResult.status >= 400) {
      if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] 无UA探测失败，带浏览器UA重试`)
      const uaResult = await probeGetRangeToFile(url, { 'User-Agent': BROWSER_USER_AGENT })
      if (uaResult) {
        sourceTestLog.info(
          `[源测试] [probeAudioUrl] UA重试 -> status=${uaResult.status} ct=${uaResult.headers.get('content-type')} cl=${uaResult.headers.get('content-length')} cr=${uaResult.headers.get('content-range')}`
        )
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
    if (detail)
      sourceTestLog.info(
        `[源测试] [probeAudioUrl] HEAD 200 无Content-Length(流式)，降级为GET Range探测`
      )
    const rangeProbe = async (
      extraHeaders: Record<string, string> = {}
    ): Promise<string | null> => {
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
      sourceTestLog.info(
        `[源测试] [probeAudioUrl] Range兜底 -> ${contentLength ? `total=${contentLength}` : '仍无大小'} url=${url}`
      )
    } else {
      sourceTestLog.compact(
        `${tag} 流式响应Range探测${contentLength ? '成功' : '失败'}${contentLength ? ` (total=${contentLength})` : ''}`
      )
    }
  } else if (!detail) {
    sourceTestLog.compact(
      `${tag} 获取 URL ${headResponse.status >= 200 && headResponse.status < 400 ? '成功' : '失败'}`
    )
  }

  if (!contentLength) {
    const contentRange = response.headers.get('content-range')
    contentLength = contentRange?.match(/\/(\d+)$/)?.[1] ?? response.headers.get('content-length')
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

export const getContentTypeExt = (contentType: string | null): string => {
  return CONTENT_TYPE_MAP[contentType || ''] || ''
}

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
