import { isEncryptedFormat, parseSizeToMB } from './format'
import {
  getQualityLabel,
  LOSSLESS_TIERS,
  LOSSY_FORMATS,
  NON_AUDIO_FORMATS,
  qualityLevels,
  qualityPriority,
  RATE_LIMIT_ERROR_KEYWORDS,
  BUCKET_PRIORITY,
} from './constants'
import type {
  FullResultEntry,
  FullStats,
  QualityFailureReason,
  QualityResult,
  ResultBucket,
} from './types'

export const isRateLimitError = (errorMessage: string): boolean => {
  return RATE_LIMIT_ERROR_KEYWORDS.some((keyword) => errorMessage.includes(keyword))
}

interface QualitySizes {
  qualitySizes: Record<string, string>
  qualitySizesNum: Record<string, number>
}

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

export const isValidMusicUrl = (url: string | undefined): boolean => {
  const hasInvalidLevel = url && /level=(undefined|null|$|&)/i.test(url)
  return !!url && url.length > 10 && !hasInvalidLevel
}

interface SizeMatchResult {
  matchedQualities: string[]
  matchedQuality: string | null
  closestQuality: string | null
}

export const matchQualityBySize = (
  actualSizeRounded: number,
  qualitySizesNum: Record<string, number>,
  errorMB: number,
  requestedQuality?: string
): SizeMatchResult => {
  const matchedQualities: string[] = []
  for (const [q, expectedSize] of Object.entries(qualitySizesNum)) {
    const expectedSizeRounded = Math.round(expectedSize * 100) / 100
    if (Math.abs(actualSizeRounded - expectedSizeRounded) <= errorMB) {
      matchedQualities.push(q)
    }
  }

  const matchedQuality =
    matchedQualities.length === 1
      ? matchedQualities[0]
      : requestedQuality && matchedQualities.includes(requestedQuality)
        ? requestedQuality
        : null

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

const isKnownFormat = (ext: string): boolean =>
  knownAudioFormats.includes(ext) || isEncryptedFormat(ext)

export const resolveUrlExt = (
  realFileName: string,
  url: string | undefined,
  contentTypeExt: string
): string => {
  let urlExt = ''
  if (realFileName) {
    const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
    if (realFileExt && isKnownFormat(realFileExt)) {
      urlExt = realFileExt
    }
  }
  if (!urlExt && url) {
    const urlWithoutQuery = url.split('?')[0]
    const urlParts = urlWithoutQuery.split('.')
    const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1] : ''
    if (urlExtCandidate && isKnownFormat(urlExtCandidate.toLowerCase())) {
      urlExt = urlExtCandidate
    }
  }
  if (!urlExt && contentTypeExt) {
    urlExt = contentTypeExt
  }
  return urlExt || '未知'
}

export const classifyPlayability = (urlExt: string): string | null => {
  const ext = (urlExt || '').trim().toLowerCase()
  if (!ext || ext === '未知') return null
  if (isEncryptedFormat(ext)) return `加密容器(${ext})`
  if (NON_AUDIO_FORMATS.has(ext)) return `非音频内容(${ext})`
  return null
}

const inferReason = (result: QualityResult): QualityFailureReason => {
  if (result.reason) return result.reason
  const err = result.error || ''
  if (!err) return 'unknown'
  if (isRateLimitError(err)) return 'rate-limit'
  if (result.encrypted || err.includes('加密格式') || err.includes('不可播放')) return 'unplayable'
  if (err.includes('防盗打击链')) return 'anti-theft'
  if (err.includes('无法获取文件大小')) return 'no-size'
  if (err.includes('无元数据')) return 'no-metadata'
  if (err.includes('不是音频')) return 'not-audio'
  if (/401|403|Forbidden|权限/i.test(err)) return 'permission'
  if (err.includes('URL无效') || err.includes('接口返回空结果')) return 'url-invalid'
  if (err.includes('实际') || err.includes('疑似')) return 'mismatch'
  if (err.includes('无法匹配')) return 'no-match'
  return 'unknown'
}

const actualQualityOf = (result: QualityResult): string | null => {
  const actual = result.suspected || result.actualQuality || result.matchedQuality || null
  return actual || null
}

interface DetectionResults {
  downgradeIssues: string[]
  pluginBugIssues: string[]
  typeDowngradeWarnings: string[]
}

export const buildDetectionResults = (
  qualityResults: Record<string, QualityResult>
): DetectionResults => {
  const results: DetectionResults = {
    downgradeIssues: [],
    pluginBugIssues: [],
    typeDowngradeWarnings: [],
  }

  for (const [requestedQuality, result] of Object.entries(qualityResults)) {
    if (result.success) continue

    const actualQuality = actualQualityOf(result)
    if (actualQuality && actualQuality !== requestedQuality) {
      const label = result.suspected
        ? `疑似${getQualityLabel(actualQuality)}`
        : getQualityLabel(actualQuality)
      results.downgradeIssues.push(`${getQualityLabel(requestedQuality)} --> ${label}`)

      const actualResult = qualityResults[actualQuality]
      if (actualResult && !actualResult.success) {
        const actualActualQuality = actualQualityOf(actualResult)
        if (
          actualActualQuality &&
          actualActualQuality !== actualQuality &&
          (qualityPriority[actualActualQuality] || 0) < (qualityPriority[actualQuality] || 0)
        ) {
          results.pluginBugIssues.push(
            `检测到请求${getQualityLabel(requestedQuality)}返回${getQualityLabel(actualQuality)}，但请求${getQualityLabel(actualQuality)}返回${getQualityLabel(actualActualQuality)}`
          )
        }
      }
    }

    if (result.actualFormat) {
      const expectedFormat = STANDARD_FORMATS[requestedQuality]
      if (expectedFormat && result.actualFormat.toLowerCase() !== expectedFormat) {
        results.typeDowngradeWarnings.push(
          `${getQualityLabel(requestedQuality)} --> ${result.actualFormat.toLowerCase()}`
        )
      }
    }
  }

  return results
}

const STANDARD_FORMATS: Record<string, string> = {
  master: 'flac',
  atmos_plus: 'flac',
  atmos: 'flac',
  hires: 'flac',
  flac: 'flac',
  '320k': 'mp3',
  '128k': 'mp3',
}

const isFormatDowngrade = (requestedQuality: string, actualFormat?: string): boolean => {
  if (!actualFormat || !LOSSLESS_TIERS.has(requestedQuality)) return false
  return LOSSY_FORMATS.has(actualFormat.trim().toLowerCase())
}

const permissionText = (err: string): string => {
  if (err.includes('401')) return '无权限（401）'
  if (err.includes('403') || /forbidden/i.test(err)) return '无权限（403）'
  if (err.includes('404')) return '无权限（404）'
  return '无权限'
}

const compactError = (err: string): string => err.replace(/\s*\n+\s*/g, ' ').trim() || '未知错误'

const joinBucketTexts = (texts: Partial<Record<ResultBucket, string>>): string => {
  const seen: string[] = []
  for (const bucket of BUCKET_PRIORITY) {
    const text = texts[bucket]
    if (text && !seen.includes(text)) seen.push(text)
  }
  return seen.join(' ｜ ')
}

const makeEntry = (
  buckets: ResultBucket[],
  bucketTexts: Partial<Record<ResultBucket, string>>,
  extra: Partial<FullResultEntry> = {}
): FullResultEntry => ({
  passed: buckets.length === 1 && buckets[0] === 'pass',
  actual: joinBucketTexts(bucketTexts) || '未知',
  bucketTexts,
  bucket: BUCKET_PRIORITY.find((bucket) => buckets.includes(bucket)) || 'error',
  buckets,
  ...extra,
})

export const buildFullResults = (
  qualityResults: Record<string, QualityResult>,
  hiddenQualities?: Set<string>
): { fullResults: Record<string, FullResultEntry>; fullStats: FullStats } => {
  const fullResults: Record<string, FullResultEntry> = {}
  const fullStats: FullStats = { pass: 0, downgrade: 0, warn: 0, error: 0, unavailable: 0 }

  for (const quality of qualityLevels) {
    if (hiddenQualities?.has(quality)) continue
    const result = qualityResults[quality]

    let entry: FullResultEntry

    if (!result) {
      entry = makeEntry(['error'], { error: '未测试' }, { unavailable: true })
    } else if (result.success) {
      entry = makeEntry(
        ['pass'],
        { pass: getQualityLabel(quality) },
        { format: result.actualFormat || '' }
      )
    } else {
      const reason = inferReason(result)
      const err = result.error || '未知错误'
      const actualQuality = actualQualityOf(result)
      const downgraded =
        !!actualQuality &&
        actualQuality !== quality &&
        (qualityPriority[actualQuality] || 0) < (qualityPriority[quality] || 0)
      const formatDowngrade = isFormatDowngrade(quality, result.actualFormat)

      switch (reason) {
        case 'unplayable': {
          const texts: Partial<Record<ResultBucket, string>> = {
            warn: result.encrypted
              ? `格式加密 ${result.encryptedExt || result.actualFormat || '未知'}`
              : `不可播放(${result.unplayableReason || result.actualFormat || '未知'})`,
          }
          const buckets: ResultBucket[] = ['warn']
          if (downgraded) {
            buckets.push('downgrade')
            texts.downgrade = `降级 ${getQualityLabel(actualQuality!)}`
          }
          entry = makeEntry(buckets, texts, {
            format: result.actualFormat || '',
            encrypted: result.encrypted === true,
          })
          break
        }
        case 'anti-theft':
          entry = makeEntry(['warn'], { warn: '防盗打击链' }, { unavailable: true })
          break
        case 'no-size':
          entry = makeEntry(['warn'], { warn: '无法获取文件大小，验证跳过' }, { unavailable: true })
          break
        case 'no-metadata':
          entry = makeEntry(['warn'], { warn: '无元数据，无法验证实际音质' }, { unavailable: true })
          break
        case 'not-audio':
          entry = makeEntry(
            ['error'],
            { error: '接口返回的不是音频（无有效直链）' },
            { unavailable: true }
          )
          break
        case 'no-match':
          entry = result.suspected
            ? makeEntry(['warn'], { warn: `疑似${getQualityLabel(result.suspected)}` })
            : makeEntry(['warn'], { warn: '无法匹配任何档位' }, { unavailable: true })
          break
        case 'mismatch': {
          if (!actualQuality) {
            entry = makeEntry(
              ['downgrade'],
              { downgrade: compactError(err) },
              { format: result.actualFormat || '' }
            )
            break
          }
          const actualLabel = getQualityLabel(actualQuality)
          if (!downgraded) {
            entry = makeEntry(
              ['warn'],
              { warn: `实际 ${actualLabel}` },
              { format: result.actualFormat || '' }
            )
            break
          }
          let downgradeText = `降级 ${actualLabel}`
          if (formatDowngrade && result.actualFormat) {
            downgradeText = `${downgradeText} ｜ 格式降级 ${result.actualFormat.toLowerCase()}`
          }
          entry = makeEntry(
            ['downgrade'],
            { downgrade: downgradeText },
            { format: result.actualFormat || '' }
          )
          break
        }
        case 'permission':
          entry = makeEntry(['error'], { error: permissionText(err) }, { unavailable: true })
          break
        case 'rate-limit':
        case 'api':
        case 'url-invalid':
        default:
          entry = makeEntry(['error'], { error: compactError(err) }, { unavailable: true })
          break
      }
    }

    fullResults[quality] = entry
  }

  for (const entry of Object.values(fullResults)) {
    for (const bucket of entry.buckets) fullStats[bucket]++
    if (entry.unavailable) fullStats.unavailable++
  }

  return { fullResults, fullStats }
}

interface DetectedQualityInfo {
  url: string
  time: number
}

export const pickHighestDetectedQuality = (
  detectedQualities: Record<string, DetectedQualityInfo>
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

export const summarizeFailure = (allErrors: string[], permissionWarnings: string[]): string => {
  const hasAntiTheftChain = allErrors.some((e) => e === '防盗打击链')
  const hasApiDown = allErrors.some(
    (e) => e.includes('请求失败') || e === 'Error' || e === '未知错误'
  )
  const hasNotSupported = allErrors.some(
    (e) =>
      e.includes('不支持音质') ||
      e.includes('Cannot read property') ||
      e.includes('of undefined') ||
      e === 'source init failed'
  )
  const hasAllForbidden = allErrors.some(
    (e) =>
      e.includes('401') ||
      e.includes('403') ||
      e.includes('Forbidden') ||
      e.includes('权限') ||
      e.includes('获取文件信息失败')
  )
  const hasAllNotFound = permissionWarnings.some((w) => w.includes('404'))
  const hasAllUrlInvalid = allErrors.every(
    (e) => e.includes('不匹配') && e.includes('大小: 0.00MB')
  )
  const hasRateLimit = allErrors.some((e) => e.toLowerCase().includes('too many'))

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

export { isEncryptedFormat }
