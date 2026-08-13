import { getLogFilter } from '@/utils/debugLog'
import { sourceTestLog } from '@/utils/log'

export interface ProbeResponse {
  response: Response
  contentLength: string | null
}

/** 探测音频文件：优先 HEAD，不支持时降级为 GET Range。 */
export const probeAudioUrl = async (url: string, sourceTag?: string): Promise<ProbeResponse> => {
  const detail = getLogFilter('source_test_detail')
  const tag = sourceTag ? `[${sourceTag}]` : '[源测试]'
  const headResponse = await fetch(url, { method: 'HEAD' })

  if (detail) {
    sourceTestLog.info(`[源测试] [probeAudioUrl] HEAD -> status=${headResponse.status} ct=${headResponse.headers.get('content-type')} cl=${headResponse.headers.get('content-length')} url=${url}`)
  }

  let response = headResponse
  if (headResponse.status === 405 || headResponse.status === 501 || headResponse.status === 418) {
    sourceTestLog.compact(`${tag} 首次获取 URL 失败 (status=${headResponse.status})`)
    if (detail) sourceTestLog.info(`[源测试] [probeAudioUrl] HEAD失败(${headResponse.status})，降级为GET Range请求`)

    const getResponse = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': 'Mozilla/5.0', Range: 'bytes=0-0' },
    })
    if (detail) {
      sourceTestLog.info(`[源测试] [probeAudioUrl] GET   -> status=${getResponse.status} ct=${getResponse.headers.get('content-type')} cl=${getResponse.headers.get('content-length')} cr=${getResponse.headers.get('content-range')}`)
    } else {
      sourceTestLog.compact(`${tag} 重试获取 URL ${getResponse.status >= 200 && getResponse.status < 400 ? '成功' : '失败'} (status=${getResponse.status})`)
    }
    response = getResponse
  } else if (!detail) {
    sourceTestLog.compact(`${tag} 获取 URL ${headResponse.status >= 200 && headResponse.status < 400 ? '成功' : '失败'}`)
  }

  const contentRange = response.headers.get('content-range')
  const contentLength =
    contentRange?.match(/\/(\d+)$/)?.[1] ?? response.headers.get('content-length')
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
