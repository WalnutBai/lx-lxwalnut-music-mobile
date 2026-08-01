type LogFn = (msg: string) => void

const noopLog: LogFn = () => {}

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

// 明确非音频的 Content-Type（HTML/JSON 等，常见于失效的 API 网关返回）
const isNonAudioContentType = (headers: Headers): boolean => {
  const contentType = (headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
  if (!contentType) return false
  if (contentType.startsWith('audio/')) return false
  if (contentType === 'application/octet-stream') return false
  return true
}

// 加密文件格式黑名单（播放器无法播放）
const ENCRYPTED_EXTENSIONS = new Set([
  'mflac', 'mflac0', 'mgg', 'mgg0', 'mgg1', 'ncm',
  'kgm', 'kgma', 'kgg', 'vpr', 'kwm', 'kwl', 'kwb',
  'kwmv', 'kwac', 'kwring', 'kwshort'
])

// 可播放文件格式白名单
const PLAYABLE_EXTENSIONS = new Set([
  'mp3', 'flac', 'ogg', 'aac', 'm4a', 'wav', 'opus', 'mpeg', 'wma'
])

export interface ValidateResult {
  valid: boolean
  actualQuality?: string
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
  url: string,
  logger: LogFn = noopLog
): string => {
  let urlExt = ''

  // 1. Content-Disposition（最准确）
  const contentDisposition = headers.get('content-disposition')
  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename[*]?=(?:UTF-8''|")?([^";\s]+)/i)
    if (filenameMatch) {
      const realFileName = decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
      const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
      if (realFileExt) {
        urlExt = realFileExt
        logger(`扩展名来源: Content-Disposition -> ${urlExt}`)
      }
    }
  }

  // 2. URL 路径
  if (!urlExt && url) {
    const urlWithoutQuery = url.split('?')[0]
    const urlParts = urlWithoutQuery.split('.')
    const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1].toLowerCase() : ''
    // 只接受已知的音频扩展名，CDN 路径段不算
    if (urlExtCandidate && (PLAYABLE_EXTENSIONS.has(urlExtCandidate) || ENCRYPTED_EXTENSIONS.has(urlExtCandidate))) {
      urlExt = urlExtCandidate
      logger(`扩展名来源: URL路径 -> ${urlExt}`)
    }
  }

  // 3. Content-Type
  if (!urlExt) {
    const contentType = (headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const contentTypeExt = AUDIO_CONTENT_TYPES[contentType] || ''
    if (contentTypeExt) {
      urlExt = contentTypeExt
      logger(`扩展名来源: Content-Type -> ${urlExt}`)
    }
  }

  logger(`最终扩展名: ${urlExt || '未知'}`)
  return urlExt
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
 * 根据文件大小匹配最接近的音质
 */
export const matchQualityBySize = (
  actualSizeMB: number,
  qualitySizes: Record<string, { size: string | null }>
): string | null => {
  let closestQuality: string | null = null
  let smallestDiff = Infinity

  for (const [q, info] of Object.entries(qualitySizes)) {
    const qSizeStr = info?.size
    if (!qSizeStr) continue
    const qSizeMB = typeof qSizeStr === 'string' ? parseSizeToMB(qSizeStr) : qSizeStr / (1024 * 1024)
    if (qSizeMB <= 0) continue
    const diff = Math.abs(actualSizeMB - qSizeMB)
    if (diff < smallestDiff) {
      smallestDiff = diff
      closestQuality = q
    }
  }

  return closestQuality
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

  try {
    logger('========== 开始验证 ==========')
    logger(`请求音质: ${requestedQuality || '未指定'}`)

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('HEAD请求超时')), timeout)
    })

    const fetchPromise = fetch(url, {
      method: 'HEAD',
      headers: { 'User-Agent': 'Mozilla/5.0' }
    })

    const resp = await Promise.race([fetchPromise, timeoutPromise])

    logger(`HEAD请求: status=${resp.status}`)

    // HEAD 请求失败时，尝试 GET 请求验证
    if (!resp.ok) {
      logger(`HEAD请求失败: ${resp.status}，尝试GET请求验证...`)
      try {
        const getTimeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('GET请求超时')), timeout)
        })
        const getResp = await Promise.race([
          fetch(url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0', 'Range': 'bytes=0-0' }
          }),
          getTimeoutPromise
        ])
        logger(`GET请求: status=${getResp.status}`)
        if (getResp.ok || getResp.status === 206) {
          const cl = getResp.headers.get('content-length') || getResp.headers.get('content-range')
          const getLength = cl ? parseInt(cl.replace(/.*\//, '')) : 0
          logger(`GET请求内容长度: ${cl}`)
          if (getLength > 0) {
            const urlExt = extractFileExtension(getResp.headers, url, logger)
            if (!urlExt && isNonAudioContentType(getResp.headers)) {
              logger('❌ GET 响应为非音频 Content-Type，URL无效')
              return { valid: false, httpStatus: getResp.status }
            }
            logger(`✅ GET请求验证通过，格式: ${urlExt || '未知'}`)
            return { valid: true, actualQuality: requestedQuality, format: urlExt, httpStatus: getResp.status }
          }
        }
      } catch (e) {
        logger(`GET请求也失败: ${e}`)
      }
      logger('❌ 状态码异常，URL无效')
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    const cl = resp.headers.get('content-length')
    const contentLength = cl ? parseInt(cl) : 0
    const actualSizeMB = contentLength > 0 ? contentLength / (1024 * 1024) : 0
    logger(`content-length: ${cl} (${actualSizeMB.toFixed(2)}MB)`)

    // content-length 为 0 时，尝试 GET 请求验证
    if (cl && contentLength === 0) {
      logger(`HEAD请求content-length为0，尝试GET请求验证...`)
      try {
        const getTimeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('GET请求超时')), timeout)
        })
        const getResp = await Promise.race([
          fetch(url, {
            method: 'GET',
            headers: { 'User-Agent': 'Mozilla/5.0', 'Range': 'bytes=0-0' }
          }),
          getTimeoutPromise
        ])
        logger(`GET请求: status=${getResp.status}`)
        if (getResp.ok || getResp.status === 206) {
          const cl2 = getResp.headers.get('content-length') || getResp.headers.get('content-range')
          const getLength = cl2 ? parseInt(cl2.replace(/.*\//, '')) : 0
          logger(`GET请求内容长度: ${cl2}`)
          if (getLength > 0) {
            const urlExt = extractFileExtension(getResp.headers, url, logger)
            if (!urlExt && isNonAudioContentType(getResp.headers)) {
              logger('❌ GET 响应为非音频 Content-Type，URL无效')
              return { valid: false, httpStatus: getResp.status }
            }
            logger(`✅ GET请求验证通过，格式: ${urlExt || '未知'}`)
            return { valid: true, actualQuality: requestedQuality, format: urlExt, httpStatus: getResp.status }
          }
        }
      } catch (e) {
        logger(`GET请求也失败: ${e}`)
      }
      logger('❌ 文件大小为0且GET请求无内容，URL无效')
      logger('========== 验证结束: 无法播放 ==========')
      return { valid: false, httpStatus: resp.status }
    }

    // 提取文件扩展名
    const urlExt = extractFileExtension(resp.headers, url, logger)

    // 既无法从 URL 推断格式、Content-Type 又明确非音频（HTML/JSON 网关页）→ 判无效
    if (!urlExt && isNonAudioContentType(resp.headers)) {
      logger(`❌ 响应为非音频 Content-Type，URL无效`)
      return { valid: false, format: '', httpStatus: resp.status }
    }

    if (!skipFormatCheck) {
      // 加密格式黑名单检测
      if (urlExt && isEncryptedFormat(urlExt)) {
        logger(`❌ 检测到加密格式: ${urlExt} (黑名单)`)
        logger('========== 验证结束: 无法播放 ==========')
        return { valid: false, format: urlExt, httpStatus: resp.status }
      }

      // 可播放格式白名单检测
      if (urlExt && !isPlayableFormat(urlExt)) {
        logger(`❌ 格式不在白名单: ${urlExt}`)
        logger(`白名单: ${Array.from(PLAYABLE_EXTENSIONS).join(', ')}`)
        logger('========== 验证结束: 无法播放 ==========')
        return { valid: false, format: urlExt, httpStatus: resp.status }
      }
    }

    logger(`✅ 格式检测通过: ${urlExt}`)

    // 文件大小匹配机制
    if (requestedQuality && qualitySizes && actualSizeMB > 0) {
      const expectedSizeStr = qualitySizes[requestedQuality]?.size
      if (expectedSizeStr) {
        const expectedSizeMB = typeof expectedSizeStr === 'string'
          ? parseSizeToMB(expectedSizeStr)
          : expectedSizeStr / (1024 * 1024)

        if (expectedSizeMB > 0) {
          const sizeRatio = actualSizeMB / expectedSizeMB

          if (sizeRatio < 0.8 || sizeRatio > 1.2) {
            const closestQuality = matchQualityBySize(actualSizeMB, qualitySizes)
            if (closestQuality && closestQuality !== requestedQuality) {
              logger(`音质不匹配: 请求 ${requestedQuality}，实际 ${closestQuality}`)
              return { valid: true, actualQuality: closestQuality, actualSize: actualSizeMB, format: urlExt, httpStatus: resp.status }
            }
          }
        }
      } else {
        // 请求的音质不在列表中，用所有可用音质匹配
        const closestQuality = matchQualityBySize(actualSizeMB, qualitySizes)
        if (closestQuality && closestQuality !== requestedQuality) {
          logger(`音质降级: 请求 ${requestedQuality}，实际 ${closestQuality}`)
          return { valid: true, actualQuality: closestQuality, actualSize: actualSizeMB, format: urlExt, httpStatus: resp.status }
        }
      }
    }

    logger('========== 验证结束: 通过 ==========')
    return { valid: true, actualQuality: requestedQuality, actualSize: actualSizeMB, format: urlExt, httpStatus: resp.status }
  } catch (e: any) {
    logger(`⚠️ 请求异常，URL无效: ${e?.message || e}`)
    return { valid: false, error: e?.message || 'request_failed' }
  }
}
