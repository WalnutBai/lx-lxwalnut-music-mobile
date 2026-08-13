import { isEncryptedFormat, parseSizeToMB } from '@/core/music/urlValidator'
import { getQualityLabel, qualityLevels, qualityPriority, RATE_LIMIT_ERROR_KEYWORDS } from './constants'
import type { QualityResult, TestResult } from './types'

export const isRateLimitError = (errorMessage: string): boolean => {
  return RATE_LIMIT_ERROR_KEYWORDS.some(keyword => errorMessage.includes(keyword))
}

export interface QualitySizes {
  qualitySizes: Record<string, string>
  qualitySizesNum: Record<string, number>
}

/** 从元数据 _types 提取各音质档位的原始大小字符串与 MB 数值 */
export const extractQualitySizes = (types: any): QualitySizes => {
  const qualitySizes: Record<string, string> = {}
  const qualitySizesNum: Record<string, number> = {}
  for (const [q, info] of Object.entries(types || {})) {
    if (typeof info === 'object' && (info as any).size) {
      qualitySizes[q] = (info as any).size
      qualitySizesNum[q] = parseSizeToMB((info as any).size)
    }
  }
  return { qualitySizes, qualitySizesNum }
}

/** 判断 URL 是否有效（排除 level=undefined/null 的无效链接） */
export const isValidMusicUrl = (url: string | undefined): boolean => {
  const hasInvalidLevel = url && /level=(undefined|null|$|&)/i.test(url)
  return !!url && url.length > 10 && !hasInvalidLevel
}

export interface SizeMatchResult {
  matchedQualities: string[]
  matchedQuality: string | null
  closestQuality: string | null
}

/**
 * 按文件大小匹配元数据音质档位：
 * - 唯一精确命中 → matchedQuality（确认实际音质）
 * - 未命中但大小接近（比值 0.5~2 内最接近）→ closestQuality（仅"疑似"，不作确认）
 */
export const matchQualityBySize = (actualSizeRounded: number, qualitySizesNum: Record<string, number>, errorMB: number): SizeMatchResult => {
  const matchedQualities: string[] = []
  for (const [q, expectedSize] of Object.entries(qualitySizesNum)) {
    const expectedSizeRounded = Math.round(expectedSize * 100) / 100
    if (Math.abs(actualSizeRounded - expectedSizeRounded) <= errorMB) {
      matchedQualities.push(q)
    }
  }

  const matchedQuality = matchedQualities.length === 1 ? matchedQualities[0] : null

  // 已精确命中档位，无需再计算"疑似"档位
  if (matchedQuality) {
    return { matchedQualities, matchedQuality, closestQuality: null }
  }

  let closestQuality: string | null = null
  let smallestRatioDiff = Infinity
  for (const [candidateQuality, expectedSize] of Object.entries(qualitySizesNum)) {
    if (expectedSize <= 0) continue
    const ratio = actualSizeRounded / expectedSize
    if (ratio < 0.5 || ratio > 2) continue
    const ratioDiff = Math.abs(ratio - 1)
    if (ratioDiff < smallestRatioDiff) {
      smallestRatioDiff = ratioDiff
      closestQuality = candidateQuality
    }
  }

  return { matchedQualities, matchedQuality, closestQuality }
}

const knownAudioFormats = ['mp3', 'flac', 'aac', 'm4a', 'ogg', 'wav', 'opus', 'mflac', 'mgg']

/**
 * 判断音频格式，优先级：Content-Disposition 文件名 > URL 扩展名 > Content-Type
 */
export const resolveUrlExt = (realFileName: string, url: string | undefined, contentTypeExt: string): string => {
  let urlExt = ''
  if (realFileName) {
    const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
    if (realFileExt && knownAudioFormats.includes(realFileExt)) {
      urlExt = realFileExt
    }
  }
  if (!urlExt && url) {
    const urlWithoutQuery = url.split('?')[0]
    const urlParts = urlWithoutQuery.split('.')
    const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1] : ''
    if (urlExtCandidate && knownAudioFormats.includes(urlExtCandidate.toLowerCase())) {
      urlExt = urlExtCandidate
    }
  }
  if (!urlExt && contentTypeExt) {
    urlExt = contentTypeExt
  }
  return urlExt || '未知'
}

export interface DetectionResults {
  downgradeIssues: string[]
  pluginBugIssues: string[]
  typeDowngradeWarnings: string[]
}

/**
 * 结果归类检测：音质降级 / 插件Bug / 类型降级
 */
export const buildDetectionResults = (qualityResults: Record<string, QualityResult>): DetectionResults => {
  const detectionRules = {
    downgrade: {
      enabled: true,
      check: (requestedQuality: string, result: QualityResult) => {
        if (result.success) return null
        const actualQuality = result.error?.match(/实际[=:：]\s*疑似(\w+)/)?.[1] ||
          result.error?.match(/实际[=:：]\s*(\w+)/)?.[1] ||
          result.error?.match(/实际[:：]\s*(\w+)/)?.[1]
        const isSuspected = result.error?.includes('疑似') || false
        if (actualQuality && actualQuality !== requestedQuality) {
          const label = isSuspected ? `疑似${getQualityLabel(actualQuality)}` : getQualityLabel(actualQuality)
          return `${getQualityLabel(requestedQuality)} --> ${label}`
        }
        return null
      },
    },
    pluginBug: {
      enabled: true,
      check: (requestedQuality: string, result: QualityResult, allResults: Record<string, QualityResult>) => {
        if (result.success) return null
        const actualQuality = result.error?.match(/实际[=:]\s*(\w+)/)?.[1]
        if (actualQuality && actualQuality !== requestedQuality) {
          const actualResult = allResults[actualQuality]
          if (actualResult && !actualResult.success) {
            const actualActualQuality = actualResult.error?.match(/实际[=:]\s*(\w+)/)?.[1]
            if (actualActualQuality && qualityPriority[actualActualQuality] < qualityPriority[actualQuality]) {
              return `检测到请求${getQualityLabel(requestedQuality)}返回${getQualityLabel(actualQuality)}，但请求${getQualityLabel(actualQuality)}返回${getQualityLabel(actualActualQuality)}`
            }
          }
        }
        return null
      },
    },
    typeDowngrade: {
      enabled: true,
      standardFormats: {
        master: 'flac',
        atmos_plus: 'flac',
        atmos: 'flac',
        hires: 'flac',
        flac: 'flac',
        '320k': 'mp3',
        '128k': 'mp3',
      } as Record<string, string>,
      check: (requestedQuality: string, result: QualityResult) => {
        if (!result.actualFormat) return null
        const expectedFormat = detectionRules.typeDowngrade.standardFormats[requestedQuality]
        if (!expectedFormat) return null
        const formatLower = result.actualFormat.toLowerCase()
        if (formatLower !== expectedFormat) {
          return `${getQualityLabel(requestedQuality)} --> ${result.actualFormat.toLowerCase()}`
        }
        return null
      },
    },
  }

  const results: DetectionResults = {
    downgradeIssues: [],
    pluginBugIssues: [],
    typeDowngradeWarnings: [],
  }

  for (const [requestedQuality, result] of Object.entries(qualityResults)) {
    if (detectionRules.downgrade.enabled) {
      const issue = detectionRules.downgrade.check(requestedQuality, result)
      if (issue) results.downgradeIssues.push(issue)
    }
    if (detectionRules.pluginBug.enabled) {
      const issue = detectionRules.pluginBug.check(requestedQuality, result, qualityResults)
      if (issue) results.pluginBugIssues.push(issue)
    }
    if (detectionRules.typeDowngrade.enabled) {
      const issue = detectionRules.typeDowngrade.check(requestedQuality, result)
      if (issue) results.typeDowngradeWarnings.push(issue)
    }
  }

  return results
}

/**
 * 全量测试结果构建：逐档位归类 通过/警告/错误，并归一化冗长错误文案
 */
export const buildFullResults = (
  qualityResults: Record<string, QualityResult>,
): { fullResults: TestResult['fullResults']; fullStats: TestResult['fullStats'] } => {
  const fr: Record<string, { passed: boolean; actual: string; encrypted?: boolean; format?: string; category: 'error' | 'warn' }> = {}
  let passCount = 0, warnCount = 0, errorCount = 0
  for (const q of qualityLevels) {
    const r = qualityResults[q]
    if (!r) {
      fr[q] = { passed: false, actual: '未测试', category: 'error' }
      errorCount++
      continue
    }
    if (r.success) {
      fr[q] = { passed: true, actual: getQualityLabel(q), format: r.actualFormat || '' }
      passCount++
    } else {
      const err = r.error || ''
      const isEncrypted = r.encrypted === true
      const isSuspected = err.includes('疑似')
      const isRateLimit = isRateLimitError(err)
      const isPermissionErr = /401|403|404/.test(err) || err.includes('Forbidden') || err.includes('权限')
      const isApiFail = err.includes('请求失败') || err === 'Error' || err === '未知错误' || err.includes('所有获取播放链接') || err.includes('无法播放')
      const isUrlInvalid = err.includes('URL无效') || err.includes('接口返回空结果')
      let displayActual = err
      let category: 'error' | 'warn'
      if (err.includes('所有获取播放链接的方式均失败')) {
        displayActual = '链接获取失败'
        category = 'error'
        errorCount++
      } else if (isEncrypted) {
        displayActual = `加密 ${r.encryptedExt || '未知'}`
        category = 'warn'
        warnCount++
      } else if (isSuspected) {
        const match = err.match(/疑似(\w+)/)
        displayActual = match ? `疑似${getQualityLabel(match[1])}` : err
        category = 'warn'
        warnCount++
      } else if (err.includes('实际=')) {
        const match = err.match(/实际=(\w+)/)
        const actualQ = match ? match[1] : ''
        const fmt = r.actualFormat || ''
        if (fmt && !['mp3', 'flac', 'aac', 'm4a', 'ogg', 'wav', 'opus'].includes(fmt.toLowerCase())) {
          displayActual = `格式降级 ${fmt}`
        } else {
          displayActual = `音质降级 ${getQualityLabel(actualQ)}`
        }
        category = 'warn'
        warnCount++
      } else if (isRateLimit || isPermissionErr || isApiFail || isUrlInvalid) {
        displayActual = err
        category = 'error'
        errorCount++
      } else {
        displayActual = err
        category = 'error'
        errorCount++
      }
      fr[q] = { passed: false, actual: displayActual, encrypted: isEncrypted, format: r.actualFormat || '', category }
    }
  }
  return { fullResults: fr, fullStats: { pass: passCount, warn: warnCount, error: errorCount } }
}

export interface DetectedQualityInfo {
  url: string
  time: number
}

/**
 * 无精确命中时，从各档位探测到的更高实际音质中裁定最高档（可能为"疑似"）
 */
export const pickHighestDetectedQuality = (
  detectedQualities: Record<string, DetectedQualityInfo>,
): { quality: string | null; isSuspected: boolean } => {
  let highestDetectedQuality: string | null = null
  let highestDetectedPriority = -1
  let isSuspected = false
  for (const detectedQuality of Object.keys(detectedQualities)) {
    const actualQualityName = detectedQuality.startsWith('suspected_')
      ? detectedQuality.replace('suspected_', '')
      : detectedQuality
    const priority = qualityPriority[actualQualityName] || 0
    if (priority > highestDetectedPriority) {
      highestDetectedPriority = priority
      highestDetectedQuality = actualQualityName
      isSuspected = detectedQuality.startsWith('suspected_')
    }
  }
  return { quality: highestDetectedQuality, isSuspected }
}

/**
 * 汇总各档位错误，归纳为可读的失败原因（接口挂了/不支持/限流/403/404 等）
 */
export const summarizeFailure = (allErrors: string[], permissionWarnings: string[]): string => {
  const hasAntiTheftChain = allErrors.some(e => e === '防盗打击链')
  const hasApiDown = allErrors.some(e =>
    e.includes('请求失败') ||
    e === 'Error' ||
    e === '未知错误'
  )
  const hasNotSupported = allErrors.some(e =>
    e.includes('不支持音质') ||
    e.includes('Cannot read property') ||
    e.includes('of undefined') ||
    e === 'source init failed'
  )
  const hasAllForbidden = allErrors.some(e =>
    e.includes('401') ||
    e.includes('403') ||
    e.includes('Forbidden') ||
    e.includes('权限') ||
    e.includes('获取文件信息失败')
  )
  const hasAllNotFound = permissionWarnings.some(w => w.includes('404'))
  const hasAllUrlInvalid = allErrors.every(e => e.includes('不匹配') && e.includes('大小: 0.00MB'))
  const hasRateLimit = allErrors.some(e => e.toLowerCase().includes('too many'))

  let errorMessage = '接口挂了'
  if (hasAntiTheftChain) errorMessage = '防盗打击链'
  else if (hasNotSupported) errorMessage = '不支持该平台'
  else if (hasRateLimit) errorMessage = '请求被高频拦截了'
  else if (hasApiDown) errorMessage = '接口挂了'
  else if (hasAllForbidden) errorMessage = '接口返回全部数据不可用(403)'
  else if (hasAllNotFound) errorMessage = '接口返回全部数据不可用(404)'
  else if (hasAllUrlInvalid) errorMessage = '接口返回全部数据不可用'
  return errorMessage

}

/** 检测 URL 是否为加密格式（mflac/mgg 等） */
export { isEncryptedFormat }
