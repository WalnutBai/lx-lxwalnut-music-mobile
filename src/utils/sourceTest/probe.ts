import RNFetchBlob from 'rn-fetch-blob'
import { getLogFilter } from '@/utils/debugLog'
import { sourceTestLog } from '@/utils/log'
import { probeGetRangeToFile, BROWSER_USER_AGENT } from '@/utils/urlProbe'

interface ProbeResponse {
  response: Response
  contentLength: string | null
}

const HEAD_TIMEOUT_MS = 10 * 1000

// content-type 探测失败时的兜底：按本地文件扩展名推断（音源测试只需区分音频/非音频）。
const contentTypeFromLocalExt = (path: string): string => {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  if (ext === 'flac') return 'audio/flac'
  if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') return 'audio/mp4'
  if (ext === 'mp3') return 'audio/mpeg'
  if (ext === 'wav') return 'audio/wav'
  return 'application/octet-stream'
}

export const probeAudioUrl = async (url: string, sourceTag?: string): Promise<ProbeResponse> => {
  const detail = getLogFilter('source_test_detail')
  const tag = sourceTag ? `[${sourceTag}]` : '[TEST][probe]'

  // 加密档（如汽水 hires/atmos）getMusicUrl 返回的是本地解密后的 file:// 文件。
  // RN 的 fetch 对 file:// 走 HTTP HEAD 语义拿不到 content-length，会被误判为
  // 「无法获取文件大小，验证跳过」。本地文件直接用文件系统 stat 读取真实大小。
  if (url.startsWith('file://')) {
    const localPath = url.slice('file://'.length)
    try {
      const stat = await RNFetchBlob.fs.stat(localPath)
      const size = String(stat.size)
      const headers = new Headers()
      headers.set('content-length', size)
      headers.set('content-type', contentTypeFromLocalExt(localPath))
      if (detail) {
        sourceTestLog.info(
          `[TEST][probe] local file stat -> size=${size} ct=${headers.get('content-type')} path=${localPath}`
        )
      }
      return {
        response: {
          status: 200,
          statusText: 'OK',
          ok: true,
          headers,
        } as Response,
        contentLength: size,
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      sourceTestLog.event(
        `${tag} local_file_stat_failed (${message})`,
        `${tag} local_file_stat_failed`
      )
      throw new Error(`audio_probe_failed: ${message}`)
    }
  }

  const headController = new AbortController()
  const headTimer = setTimeout(() => headController.abort(), HEAD_TIMEOUT_MS)
  let headResponse: Response
  try {
    headResponse = await fetch(url, { method: 'HEAD', signal: headController.signal })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    sourceTestLog.event(
      `${tag} first_url_fetch_failed (${message.includes('abort') ? 'timeout' : 'network_error'})`,
      `${tag} first_url_fetch_failed`
    )
    throw new Error(`audio_probe_failed: ${message}`)
  } finally {
    clearTimeout(headTimer)
  }

  if (detail) {
    sourceTestLog.info(
      `[TEST][probe] HEAD -> status=${headResponse.status} ct=${headResponse.headers.get('content-type')} cl=${headResponse.headers.get('content-length')} url=${url}`
    )
  }

  let response = headResponse
  let contentLength: string | null = null
  const headCl = headResponse.headers.get('content-length')
  if (headResponse.status === 405 || headResponse.status === 501 || headResponse.status === 418) {
    sourceTestLog.compact(`${tag} first_url_fetch_failed (status=${headResponse.status})`)
    if (detail)
      sourceTestLog.info(
        `[TEST][probe] HEAD failed (${headResponse.status}), fallback to GET Range`
      )

    let getResult = await probeGetRangeToFile(url)
    if (getResult) {
      if (detail) {
        sourceTestLog.info(
          `[TEST][probe] GET -> status=${getResult.status} ct=${getResult.headers.get('content-type')} cl=${getResult.headers.get('content-length')} cr=${getResult.headers.get('content-range')}`
        )
      } else {
        sourceTestLog.compact(
          `${tag} retry_url_fetch ${getResult.status >= 200 && getResult.status < 400 ? 'succeeded' : 'failed'} (status=${getResult.status})`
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
      if (detail) sourceTestLog.info(`[TEST][probe] probe_without_ua_failed, retry with browser UA`)
      const uaResult = await probeGetRangeToFile(url, { 'User-Agent': BROWSER_USER_AGENT })
      if (uaResult) {
        sourceTestLog.info(
          `[TEST][probe] UA retry -> status=${uaResult.status} ct=${uaResult.headers.get('content-type')} cl=${uaResult.headers.get('content-length')} cr=${uaResult.headers.get('content-range')}`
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
        `[TEST][probe] HEAD 200 without content-length (streaming), fallback to GET Range`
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
      if (detail)
        sourceTestLog.info(`[TEST][probe] range_probe_without_ua_failed, retry with browser UA`)
      contentLength = await rangeProbe({ 'User-Agent': BROWSER_USER_AGENT })
    }
    if (detail) {
      sourceTestLog.info(
        `[TEST][probe] range_fallback -> ${contentLength ? `total=${contentLength}` : 'size_unknown'} url=${url}`
      )
    } else {
      sourceTestLog.compact(
        `${tag} streaming_range_probe ${contentLength ? 'succeeded' : 'failed'}${contentLength ? ` (total=${contentLength})` : ''}`
      )
    }
  } else if (!detail) {
    sourceTestLog.compact(
      `${tag} fetch_url ${headResponse.status >= 200 && headResponse.status < 400 ? 'succeeded' : 'failed'}`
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
