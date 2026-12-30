import { probeGetRangeToFile, BROWSER_USER_AGENT, type FileProbeResult } from '@/utils/urlProbe'
import { isQmcRelayUrl } from '@/core/qmc'

type LogFn = (msg: string) => void

const noopLog: LogFn = () => {}

const probeWithBrowserUA = async (
  url: string,
  timeout: number,
  logger: LogFn
): Promise<FileProbeResult | null> => {
  try {
    const uaResp = await probeGetRangeToFile(url, { 'User-Agent': BROWSER_USER_AGENT }, timeout)
    if (uaResp) {
      logger(
        `带UA重试GET: status=${uaResp.status} ct=${uaResp.headers.get('content-type')} cl=${uaResp.headers.get('content-length')} cr=${uaResp.headers.get('content-range')}`
      )
      if (uaResp.status === 200 || uaResp.status === 206) return uaResp
    }
  } catch (e) {
    logger(`带UA重试GET也失败: ${e}`)
  }
  return null
}

const buildProbeSuccess = (
  getResp: FileProbeResult,
  url: string,
  qualitySizes: Record<string, { size: string | null }> | undefined,
  logger: LogFn
): ValidateResult | null => {
  const getLength = getResp.totalBytes
  if (getLength <= 0) return null
  const getHeaders = getResp.headers as unknown as Headers
  const { ext: urlExt } = extractFileExtension(getHeaders, url)
  if (!urlExt && isNonAudioContentType(getHeaders, url)) {
    logger(
      `GET响应为非音频Content-Type，URL无效 (ct=${getResp.headers.get('content-type')} url=${url})`
    )
    return { valid: false, httpStatus: getResp.status }
  }
  logger(`GET请求验证通过，格式: ${urlExt || '未知'}`)
  const actualSizeMB = getLength / (1024 * 1024)
  return {
    valid: true,
    ...detectQualityBySize(actualSizeMB, qualitySizes),
    actualSize: actualSizeMB,
    format: urlExt,
    httpStatus: getResp.status,
  }
}

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/opus': 'opus',
  'audio/x-mpeg': 'mp3',
  'audio/x-ogg': 'ogg',
  'application/octet-stream': '',
}

const isNonAudioContentType = (headers: Headers, url = ''): boolean => {
  const contentType = (headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!contentType) return false
  if (contentType.startsWith('audio/')) return false
  if (contentType === 'application/octet-stream') return false
  return true
}
const ENCRYPTED_EXTENSIONS = new Set([
  'mflac',
  'mflac0',
  'mgg',
  'mgg0',
  'mgg1',
  'ncm',
  'kgm',
  'kgma',
  'kgg',
  'vpr',
  'kwm',
  'kwl',
  'kwb',
  'kwmv',
  'kwac',
  'kwring',
  'kwshort',
])

const PLAYABLE_EXTENSIONS = new Set([
  'mp3',
  'flac',
  'ogg',
  'aac',
  'm4a',
  'wav',
  'opus',
  'mpeg',
  'wma',
])

interface ValidateResult {
  valid: boolean
  actualQuality?: string
  /** Whether actualQuality is confirmed by an exact size match or only a fallback estimate. */
  qualityConfidence?: 'confirmed' | 'suspected'
  actualSize?: number
  format?: string
  httpStatus?: number
  error?: string
}

interface ValidateOptions {
  skipFormatCheck?: boolean
  timeout?: number
  source?: string
}

const extractFileExtension = (headers: Headers, url: string): { ext: string; source: string } => {
  const contentDisposition = headers.get('content-disposition')
  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename[*]?=(?:UTF-8''|")?([^";\s]+)/i)
    if (filenameMatch) {
      const realFileName = decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
      const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
      if (realFileExt) return { ext: realFileExt, source: 'Content-Disposition' }
    }
  }

  if (url) {
    const urlWithoutQuery = url.split('?')[0]
    const urlParts = urlWithoutQuery.split('.')
    const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1].toLowerCase() : ''
    if (
      urlExtCandidate &&
      (PLAYABLE_EXTENSIONS.has(urlExtCandidate) || ENCRYPTED_EXTENSIONS.has(urlExtCandidate))
    ) {
      return { ext: urlExtCandidate, source: 'URL路径' }
    }
  }

  // 3. Content-Type
  const contentType = (headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  const contentTypeExt = AUDIO_CONTENT_TYPES[contentType] || ''
  if (contentTypeExt) return { ext: contentTypeExt, source: 'Content-Type' }

  return { ext: '', source: '未知' }
}

export const isEncryptedFormat = (ext: string): boolean => {
  return ENCRYPTED_EXTENSIONS.has(ext.toLowerCase())
}

const isPlayableFormat = (ext: string): boolean => {
  return PLAYABLE_EXTENSIONS.has(ext.toLowerCase())
}

export const parseSizeToMB = (sizeStr: string): number => {
  const match = sizeStr.match(/^([\d.]+)\s*(MB|KB|GB)$/i)
  if (!match) return 0
  const num = parseFloat(match[1])
  const unit = match[2].toUpperCase()
  if (unit === 'KB') return num / 1024
  if (unit === 'GB') return num * 1024
  return num
}

// Only report an actual quality when the complete file size matches exactly
// after the two-decimal precision used by source metadata. The nearest quality
// and a percentage tolerance are not evidence.
export const confirmQualityBySize = (
  actualSizeMB: number,
  qualitySizes: Record<string, { size: string | null }> | undefined,
  logger: LogFn
): string | undefined => {
  const result = confirmQualityBySizeSilent(actualSizeMB, qualitySizes)
  if (result) logger(`真实音质已按大小确认: ${result}（${actualSizeMB.toFixed(2)}MB）`)
  return result
}

const confirmQualityBySizeSilent = (
  actualSizeMB: number,
  qualitySizes: Record<string, { size: string | null }> | undefined
): string | undefined => {
  if (!qualitySizes || actualSizeMB <= 0) return undefined

  const matches: string[] = []
  for (const [quality, info] of Object.entries(qualitySizes)) {
    if (!info?.size) continue
    const expectedSizeMB = parseSizeToMB(info.size)
    if (expectedSizeMB <= 0) continue

    const actualRoundedMB = Math.round(actualSizeMB * 100) / 100
    const expectedRoundedMB = Math.round(expectedSizeMB * 100) / 100
    if (actualRoundedMB === expectedRoundedMB) {
      matches.push(quality)
    }
  }

  if (matches.length === 1) return matches[0]
  return undefined
}

/**
 * Fallback used only after there is no exact metadata-size match. Some sources
 * return the same quality re-encoded in a smaller container such as OGG.
 * The result is deliberately marked as suspected by the caller.
 */
export const findSuspectedQualityBySize = (
  actualSizeMB: number,
  qualitySizes: Record<string, { size: string | null }> | undefined
): string | undefined => {
  if (!qualitySizes || actualSizeMB <= 0) return undefined

  let suspectedQuality: string | undefined
  let smallestRatioDiff = Infinity
  for (const [quality, info] of Object.entries(qualitySizes)) {
    if (!info?.size) continue
    const expectedSizeMB = parseSizeToMB(info.size)
    if (expectedSizeMB <= 0) continue

    const ratio = actualSizeMB / expectedSizeMB
    if (ratio < 0.5 || ratio > 2) continue
    const ratioDiff = Math.abs(ratio - 1)
    if (ratioDiff < smallestRatioDiff) {
      smallestRatioDiff = ratioDiff
      suspectedQuality = quality
    }
  }
  return suspectedQuality
}

const detectQualityBySize = (
  actualSizeMB: number,
  qualitySizes: Record<string, { size: string | null }> | undefined
): Pick<ValidateResult, 'actualQuality' | 'qualityConfidence'> => {
  const confirmedQuality = confirmQualityBySizeSilent(actualSizeMB, qualitySizes)
  if (confirmedQuality) return { actualQuality: confirmedQuality, qualityConfidence: 'confirmed' }

  const suspectedQuality = findSuspectedQualityBySize(actualSizeMB, qualitySizes)
  if (suspectedQuality) return { actualQuality: suspectedQuality, qualityConfidence: 'suspected' }
  return {}
}

const getTheoreticalSizeMB = (
  requestedQuality: string | undefined,
  qualitySizes?: Record<string, { size: string | null }>
): string => {
  if (!requestedQuality || !qualitySizes) return '未知'
  const sizeStr = qualitySizes[requestedQuality]?.size
  if (!sizeStr) return '未知'
  const mb = parseSizeToMB(sizeStr)
  return mb > 0 ? `${mb.toFixed(2)}MB` : '未知'
}

export const validateAudioUrl = async (
  url: string,
  requestedQuality?: string,
  qualitySizes?: Record<string, { size: string | null }>,
  logger: LogFn = noopLog,
  options: ValidateOptions = {}
): Promise<ValidateResult> => {
  const { skipFormatCheck = false, timeout = 5000, source } = options

  if (url.startsWith('file://') || url.startsWith('/')) {
    logger('本地文件，跳过验证')
    return { valid: true, actualQuality: requestedQuality }
  }

  if (isQmcRelayUrl(url)) {
    logger('QMC 本地解密流，跳过远端探测')
    return { valid: true, actualQuality: requestedQuality }
  }

  if (source === 'bilibili') {
    logger('Bilibili 源，跳过验证')
    return { valid: true, actualQuality: '192k' }
  }

  if (source === 'joox') {
    // JOOX 直链带 vkey/hdnts 签名且有效期很短，HEAD/Range 探测既慢又可能被拒，
    // 直接放行，播放失败时再走换源/刷新逻辑
    logger('JOOX 音乐源，跳过验证')
    return { valid: true, actualQuality: requestedQuality }
  }

  if (source === 'am') {
    // Apple Music 由插件返回 HLS/签名地址，远端 HEAD 探测无意义且容易误判
    logger('Apple Music 插件源，跳过验证')
    return { valid: true, actualQuality: requestedQuality }
  }

  if (source === 'qs') {
    // 汽水由内置接口或插件给出可播地址（插件代理链甚至不支持 HEAD），
    // 远端探测既慢又容易误判，直接放行，播放失败时再走换源/刷新逻辑
    logger('汽水音乐源，跳过验证')
    return { valid: true, actualQuality: requestedQuality, qualityConfidence: 'suspected' }
  }

  let resp: Response | undefined
  try {
    const theoreticalSizeMB = getTheoreticalSizeMB(requestedQuality, qualitySizes)

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('HEAD请求超时')), timeout)
    })

    const fetchPromise = fetch(url, {
      method: 'HEAD',
    })

    resp = await Promise.race([fetchPromise, timeoutPromise])

    if (!resp.ok) {
      logger(`HEAD请求失败: ${resp.status} ${resp.statusText}，尝试GET请求验证...`)
      logger(
        `HEAD响应 headers: ct=${resp.headers.get('content-type')} cl=${resp.headers.get('content-length')} cd=${resp.headers.get('content-disposition')}`
      )
      try {
        const getResp = await probeGetRangeToFile(url, {}, timeout)
        if (getResp) {
          logger(
            `GET请求: status=${getResp.status} ct=${getResp.headers.get('content-type')} cl=${getResp.headers.get('content-length')} cr=${getResp.headers.get('content-range')}`
          )
          if (getResp.status === 200 || getResp.status === 206) {
            const contentRange = getResp.headers.get('content-range')
            const getLength = getResp.totalBytes
            logger(
              `GET请求完整文件大小: ${getLength || '未知'}${contentRange ? ` (Content-Range: ${contentRange})` : ''}`
            )
            if (getLength > 0) {
              const getHeaders = getResp.headers as unknown as Headers
              const { ext: urlExt } = extractFileExtension(getHeaders, url)
              if (!urlExt && isNonAudioContentType(getHeaders, url)) {
                logger(
                  `GET响应为非音频Content-Type，URL无效 (headStatus=${resp.status} gettStatus=${getResp.status} ct=${getResp.headers.get('content-type')} url=${url})`
                )
                return { valid: false, httpStatus: getResp.status }
              }
              logger(`GET请求验证通过，格式: ${urlExt || '未知'}`)
              const actualSizeMB = getLength / (1024 * 1024)
              return {
                valid: true,
                ...detectQualityBySize(actualSizeMB, qualitySizes),
                actualSize: actualSizeMB,
                format: urlExt,
                httpStatus: getResp.status,
              }
            }
          }
        }
        const uaResult = await probeWithBrowserUA(url, timeout, logger)
        if (uaResult) {
          const success = buildProbeSuccess(uaResult, url, qualitySizes, logger)
          if (success) return success
        }
      } catch (e) {
        logger(`GET请求也失败: ${e} (headStatus=${resp.status} url=${url})`)
      }
      logger(`状态码异常，URL无效 (headStatus=${resp.status} url=${url})`)
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    const cl = resp.headers.get('content-length')
    logger(`HEAD: status=${resp.status} ct=${resp.headers.get('content-type')} cl=${cl || 0}`)

    let effectiveCl = cl
    if (!cl) {
      try {
        const streamResp = await probeGetRangeToFile(url, {}, timeout)
        if (streamResp && (streamResp.status === 200 || streamResp.status === 206)) {
          const cr = streamResp.headers.get('content-range')
          const rangeTotal =
            cr?.match(/\/(\d+)\s*$/)?.[1] ?? streamResp.headers.get('content-length')
          if (rangeTotal) {
            effectiveCl = rangeTotal
            logger(
              `HEAD无Content-Length(流式)，GET Range探测: status=${streamResp.status} cr=${cr || '无'} -> 大小=${rangeTotal}`
            )
          }
        }
      } catch {}
    }

    const contentLength = effectiveCl ? parseInt(effectiveCl) : 0
    const actualSizeMB = contentLength > 0 ? contentLength / (1024 * 1024) : 0

    if (cl && contentLength === 0) {
      logger(`HEAD请求content-length为0，尝试GET请求验证...`)
      try {
        const getResp = await probeGetRangeToFile(url, {}, timeout)
        if (getResp) {
          logger(
            `GET请求: status=${getResp.status} ct=${getResp.headers.get('content-type')} cl=${getResp.headers.get('content-length')} cr=${getResp.headers.get('content-range')}`
          )
          if (getResp.status === 200 || getResp.status === 206) {
            const contentRange = getResp.headers.get('content-range')
            const getLength = getResp.totalBytes
            logger(
              `GET请求完整文件大小: ${getLength || '未知'}${contentRange ? ` (Content-Range: ${contentRange})` : ''}`
            )
            if (getLength > 0) {
              const getHeaders = getResp.headers as unknown as Headers
              const { ext: urlExt } = extractFileExtension(getHeaders, url)
              logger(`GET请求验证通过，格式: ${urlExt || '未知'}`)
              const actualSizeMB = getLength / (1024 * 1024)
              return {
                valid: true,
                ...detectQualityBySize(actualSizeMB, qualitySizes),
                actualSize: actualSizeMB,
                format: urlExt,
                httpStatus: getResp.status,
              }
            }
          }
        }
        const uaResult = await probeWithBrowserUA(url, timeout, logger)
        if (uaResult) {
          const success = buildProbeSuccess(uaResult, url, qualitySizes, logger)
          if (success) return success
        }
      } catch (e) {
        logger(`GET请求也失败: ${e} (headStatus=${resp.status} url=${url})`)
      }
      logger(`文件大小为0且GET请求无内容，URL无效 (headStatus=${resp.status} url=${url})`)
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    let { ext: urlExt, source: extSource } = extractFileExtension(resp.headers, url)
    const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const contentTypeExt = AUDIO_CONTENT_TYPES[contentType] || ''

    if (!urlExt && isNonAudioContentType(resp.headers, url)) {
      logger(
        `响应为非音频Content-Type，URL无效 (status=${resp.status} ct=${resp.headers.get('content-type')} url=${url})`
      )
      return { valid: false, format: '', httpStatus: resp.status }
    }

    if (urlExt && !isPlayableFormat(urlExt) && isNonAudioContentType(resp.headers, url)) {
      logger(
        `URL 后缀 ${urlExt} 不可播放，且 Content-Type=${contentType} 非音频，URL无效 (status=${resp.status} url=${url})`
      )
      return { valid: false, format: urlExt, httpStatus: resp.status }
    }

    if (!skipFormatCheck) {
      if (urlExt && isEncryptedFormat(urlExt)) {
        logger(`检测到加密格式: ${urlExt} (黑名单)，URL=${url}`)
        logger('========== 验证结束: 无法播放 ==========')
        return { valid: false, format: urlExt, httpStatus: resp.status }
      }

      if (urlExt && !isPlayableFormat(urlExt)) {
        // Unknown extension (e.g. NetEase cloud-drive `.data`) is not proof of a bad file;
        // the response Content-Type is. Trust it only when it says audio.
        if (contentTypeExt) {
          logger(
            `URL 后缀 ${urlExt} 不在白名单，但 Content-Type=${contentType}，按 ${contentTypeExt} 处理`
          )
          urlExt = contentTypeExt
          extSource = 'Content-Type'
        } else {
          logger(`格式不在白名单: ${urlExt}，URL=${url}`)
          logger(`白名单: ${Array.from(PLAYABLE_EXTENSIONS).join(', ')}`)
          logger('========== 验证结束: 无法播放 ==========')
          return { valid: false, format: urlExt, httpStatus: resp.status }
        }
      }
    }

    const { actualQuality, qualityConfidence } = detectQualityBySize(actualSizeMB, qualitySizes)
    const qualityLabel = actualQuality
      ? `${actualQuality}${qualityConfidence === 'suspected' ? '(疑似)' : ''}`
      : '未识别'
    logger(
      `格式: ${urlExt || '未知'}(${extSource}) | 音质: 请求 ${requestedQuality || '未知'} → 实际 ${qualityLabel} | 理论: ${theoreticalSizeMB} | 实际: ${actualSizeMB.toFixed(2)}MB`
    )
    logger('验证通过')
    return {
      valid: true,
      actualQuality,
      qualityConfidence,
      actualSize: actualSizeMB,
      format: urlExt,
      httpStatus: resp.status,
    }
  } catch (e: any) {
    logger(`请求异常，URL无效: ${e?.message || e} | status=${resp?.status} url=${url}`)
    return { valid: false, error: e?.message || 'request_failed' }
  }
}
