import { probeGetRangeToFile, BROWSER_USER_AGENT, type FileProbeResult } from '@/utils/urlProbe'

type LogFn = (msg: string) => void

const noopLog: LogFn = () => {}

/**
 * 第三优先级探测：前两步（HEAD、无 UA 的 GET）都失败后，
 * 用带浏览器 UA 的 GET Range 再试一次。
 * 原因：部分代理/CDN（如 Meting API）对无 UA / 非浏览器 UA 的探测返回 418/403 风控拒绝，
 * 但正常播放（浏览器 UA）可用；而另一部分服务器对带 UA 的探测反而 403（如网易 d1），
 * 所以带 UA 只能作为最后兜底尝试，不能作为默认。
 * @returns 探测成功（status 200/206）返回结果；失败返回 null
 */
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

/** 将一次成功的探测结果转为验证结果（大小 + 格式 + 音质确认） */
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
      `❌ GET响应为非音频Content-Type，URL无效 (ct=${getResp.headers.get('content-type')} url=${url})`
    )
    return { valid: false, httpStatus: getResp.status }
  }
  logger(`✅ GET请求验证通过，格式: ${urlExt || '未知'}`)
  const actualSizeMB = getLength / (1024 * 1024)
  return {
    valid: true,
    ...detectQualityBySize(actualSizeMB, qualitySizes),
    actualSize: actualSizeMB,
    format: urlExt,
    httpStatus: getResp.status,
  }
}

// Content-Type 到文件扩展名的映射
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

// 汽水 CDN 可能把音频 MP4 错标为 video/mp4；只有 URL 明确声明 audio_mp4 时放行。
const isQishuiAudioMp4Url = (url: string): boolean => {
  try {
    return new URL(url).searchParams.get('mime_type') === 'audio_mp4'
  } catch {
    return false
  }
}

const isNonAudioContentType = (headers: Headers, url = ''): boolean => {
  const contentType = (headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!contentType) return false
  if (contentType.startsWith('audio/')) return false
  if (contentType === 'application/octet-stream') return false
  if (contentType === 'video/mp4' && isQishuiAudioMp4Url(url)) return false
  return true
}
// 加密文件格式黑名单（播放器无法播放）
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

// 可播放文件格式白名单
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

export interface ValidateResult {
  valid: boolean
  actualQuality?: string
  /** Whether actualQuality is confirmed by an exact size match or only a fallback estimate. */
  qualityConfidence?: 'confirmed' | 'suspected'
  actualSize?: number
  format?: string
  httpStatus?: number
  error?: string
}

export interface ValidateOptions {
  skipFormatCheck?: boolean
  timeout?: number
  source?: string
}

/**
 * 从 HTTP 响应头和 URL 中提取文件扩展名
 * 优先级: Content-Disposition > URL路径 > Content-Type
 */
export const extractFileExtension = (
  headers: Headers,
  url: string
): { ext: string; source: string } => {
  // 1. Content-Disposition（最准确）
  const contentDisposition = headers.get('content-disposition')
  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename[*]?=(?:UTF-8''|")?([^";\s]+)/i)
    if (filenameMatch) {
      const realFileName = decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
      const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
      if (realFileExt) return { ext: realFileExt, source: 'Content-Disposition' }
    }
  }

  // 2. URL 路径
  if (url) {
    const urlWithoutQuery = url.split('?')[0]
    const urlParts = urlWithoutQuery.split('.')
    const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1].toLowerCase() : ''
    // 只接受已知的音频扩展名，CDN 路径段不算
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

/**
 * 检查文件格式是否为加密格式（黑名单）
 */
export const isEncryptedFormat = (ext: string): boolean => {
  return ENCRYPTED_EXTENSIONS.has(ext.toLowerCase())
}

/**
 * 检查文件格式是否可播放（白名单）
 */
export const isPlayableFormat = (ext: string): boolean => {
  return PLAYABLE_EXTENSIONS.has(ext.toLowerCase())
}

/**
 * 解析文件大小字符串为 MB 数值
 * 支持 "15.2MB"、"320KB" 等格式
 */
export const parseSizeToMB = (sizeStr: string): number => {
  const match = sizeStr.match(/^([\d.]+)\s*(MB|KB|GB)$/i)
  if (!match) return 0
  const num = parseFloat(match[1])
  const unit = match[2].toUpperCase()
  if (unit === 'KB') return num / 1024
  if (unit === 'GB') return num * 1024
  return num
}

/**
 * Return the complete resource length. A Range response normally has
 * Content-Length: 1, so Content-Range is the only trustworthy total.
 */
export const getResponseTotalBytes = (headers: Headers): number => {
  const contentRange = headers.get('content-range')
  const rangeTotal = contentRange?.match(/\/(\d+)\s*$/)?.[1]
  if (rangeTotal) return parseInt(rangeTotal)

  const contentLength = headers.get('content-length')
  return contentLength ? parseInt(contentLength) : 0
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

/**
 * 验证音频 URL 是否可播放
 *
 * @param url - 要验证的音频 URL
 * @param requestedQuality - 请求的音质（可选）
 * @param qualitySizes - 各音质的预期大小（可选，用于大小匹配）
 * @param logger - 日志函数（可选）
 * @param options - 配置选项
 */
export const validateAudioUrl = async (
  url: string,
  requestedQuality?: string,
  qualitySizes?: Record<string, { size: string | null }>,
  logger: LogFn = noopLog,
  options: ValidateOptions = {}
): Promise<ValidateResult> => {
  const { skipFormatCheck = false, timeout = 5000, source } = options

  // 本地文件跳过验证
  if (url.startsWith('file://') || url.startsWith('/')) {
    logger('本地文件，跳过验证')
    return { valid: true, actualQuality: requestedQuality }
  }

  // Bilibili 源跳过验证
  if (source === 'bilibili') {
    logger('Bilibili 源，跳过验证')
    return { valid: true, actualQuality: '192k' }
  }

  // resp 提升到 try 外声明：catch 分支的日志要引用它（原先在 catch 里访问会 ReferenceError）
  let resp: Response | undefined
  try {
    const theoreticalSizeMB = getTheoreticalSizeMB(requestedQuality, qualitySizes)

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('HEAD请求超时')), timeout)
    })

    // 探测请求不带 UA，与音源测试 probeAudioUrl 保持一致（统一以音质测试为主）。
    // 实测网易 d1 CDN 对带 Mozilla/5.0 UA 的 HEAD/GET 返回 403，不带 UA（默认 okhttp）放行。
    const fetchPromise = fetch(url, {
      method: 'HEAD',
    })

    resp = await Promise.race([fetchPromise, timeoutPromise])

    // HEAD 请求失败时，尝试 GET 请求验证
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
                  `❌ GET响应为非音频Content-Type，URL无效 (headStatus=${resp.status} gettStatus=${getResp.status} ct=${getResp.headers.get('content-type')} url=${url})`
                )
                return { valid: false, httpStatus: getResp.status }
              }
              logger(`✅ GET请求验证通过，格式: ${urlExt || '未知'}`)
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
        // 第三优先级：带浏览器 UA 再试（部分代理对无 UA 探测返回 418/403，但播放正常）
        const uaResult = await probeWithBrowserUA(url, timeout, logger)
        if (uaResult) {
          const success = buildProbeSuccess(uaResult, url, qualitySizes, logger)
          if (success) return success
        }
      } catch (e) {
        logger(`GET请求也失败: ${e} (headStatus=${resp.status} url=${url})`)
      }
      logger(`❌ 状态码异常，URL无效 (headStatus=${resp.status} url=${url})`)
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    const cl = resp.headers.get('content-length')
    logger(`HEAD: status=${resp.status} ct=${resp.headers.get('content-type')} cl=${cl || 0}`)

    // HEAD 200 但无 Content-Length（流式代理，如 mflac 解密中转）：URL 本身可播，
    // 仅为质量识别补一次 GET Range 探测拿真实大小；探测失败不判无效（保持既有可播语义）。
    // ⚠️ 只信响应头（Content-Range 总量 / Content-Length），不用落盘 stat——Range 被忽略时 stat 是部分大小。
    let effectiveCl = cl
    if (!cl) {
      try {
        const streamResp = await probeGetRangeToFile(url, {}, timeout)
        if (streamResp && (streamResp.status === 200 || streamResp.status === 206)) {
          const cr = streamResp.headers.get('content-range')
          const rangeTotal = cr?.match(/\/(\d+)\s*$/)?.[1] ?? streamResp.headers.get('content-length')
          if (rangeTotal) {
            effectiveCl = rangeTotal
            logger(`HEAD无Content-Length(流式)，GET Range探测: status=${streamResp.status} cr=${cr || '无'} -> 大小=${rangeTotal}`)
          }
        }
      } catch {
        /* 探测失败不影响可播判定 */
      }
    }

    const contentLength = effectiveCl ? parseInt(effectiveCl) : 0
    const actualSizeMB = contentLength > 0 ? contentLength / (1024 * 1024) : 0

    // content-length 为 0 时，尝试 GET 请求验证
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
              logger(`✅ GET请求验证通过，格式: ${urlExt || '未知'}`)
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
        // 第三优先级：带浏览器 UA 再试（部分代理对无 UA 探测返回 418/403，但播放正常）
        const uaResult = await probeWithBrowserUA(url, timeout, logger)
        if (uaResult) {
          const success = buildProbeSuccess(uaResult, url, qualitySizes, logger)
          if (success) return success
        }
      } catch (e) {
        logger(`GET请求也失败: ${e} (headStatus=${resp.status} url=${url})`)
      }
      logger(`❌ 文件大小为0且GET请求无内容，URL无效 (headStatus=${resp.status} url=${url})`)
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    // 提取文件扩展名
    const { ext: urlExt, source: extSource } = extractFileExtension(resp.headers, url)

    // 既无法从 URL 推断格式、Content-Type 又明确非音频（HTML/JSON 网关页）→ 判无效
    if (!urlExt && isNonAudioContentType(resp.headers, url)) {
      logger(
        `❌ 响应为非音频Content-Type，URL无效 (status=${resp.status} ct=${resp.headers.get('content-type')} url=${url})`
      )
      return { valid: false, format: '', httpStatus: resp.status }
    }

    if (!skipFormatCheck) {
      // 加密格式黑名单检测
      if (urlExt && isEncryptedFormat(urlExt)) {
        logger(`❌ 检测到加密格式: ${urlExt} (黑名单)，URL=${url}`)
        logger('========== 验证结束: 无法播放 ==========')
        return { valid: false, format: urlExt, httpStatus: resp.status }
      }

      // 可播放格式白名单检测
      if (urlExt && !isPlayableFormat(urlExt)) {
        logger(`❌ 格式不在白名单: ${urlExt}，URL=${url}`)
        logger(`白名单: ${Array.from(PLAYABLE_EXTENSIONS).join(', ')}`)
        logger('========== 验证结束: 无法播放 ==========')
        return { valid: false, format: urlExt, httpStatus: resp.status }
      }
    }

    const { actualQuality, qualityConfidence } = detectQualityBySize(
      actualSizeMB,
      qualitySizes
    )
    const qualityLabel = actualQuality
      ? `${actualQuality}${qualityConfidence === 'suspected' ? '(疑似)' : ''}`
      : '未识别'
    logger(
      `格式: ${urlExt || '未知'}(${extSource}) | 音质: 请求 ${requestedQuality || '未知'} → 实际 ${qualityLabel} | 理论: ${theoreticalSizeMB} | 实际: ${actualSizeMB.toFixed(2)}MB`
    )
    logger('✅ 验证通过')
    return {
      valid: true,
      actualQuality,
      qualityConfidence,
      actualSize: actualSizeMB,
      format: urlExt,
      httpStatus: resp.status,
    }
  } catch (e: any) {
    logger(`⚠️ 请求异常，URL无效: ${e?.message || e} | status=${resp?.status} url=${url}`)
    return { valid: false, error: e?.message || 'request_failed' }
  }
}
