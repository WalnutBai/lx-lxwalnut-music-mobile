import musicSdk from '@/utils/musicSdk'
import { log, sourceTestLog } from '@/utils/log'
import {
  getQualityLabel,
  getSourceLogTag,
  qualityLevels,
  SOURCE_IGNORED_QUALITIES,
  qualityPriority,
  SIZE_ERROR_MB,
} from './constants'
import type { SourceId } from './constants'
import type { QualityResult, SearchMode, SingleSourceTestResult, TestMode, TestRule } from './types'
import {
  buildMusicInfo,
  buildOldMusicInfo,
  enrichQsQuality,
  enrichWyQuality,
  getMusicUrlWithTimeout,
} from './request'
import { SEARCH_TIMEOUT_ERROR, searchSongForTest } from './search'
import type { MatchedSong } from './search'
import { songByIdForTest } from './songById'
import { getContentTypeExt, getRealFileName, probeAudioUrl } from './probe'
import {
  buildDetectionResults,
  buildFullResults,
  classifyPlayability,
  extractQualitySizes,
  isEncryptedFormat,
  isRateLimitError,
  isValidMusicUrl,
  matchQualityBySize,
  pickHighestDetectedQuality,
  resolveUrlExt,
  summarizeFailure,
} from './classify'

const sleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
const KW_ANTI_THEFT_MAX_SIZE_MB = 0.2
const NON_AUDIO_MAX_SIZE_MB = 0.01

interface TestSourceParams {
  source: { id: SourceId; name: string }
  keyword: string
  qualityIntervalMs: number
  qualityTimeoutMs: number
  abortController?: AbortController
  onProgress?: (msg: string) => void
  testMode?: TestMode
  searchMode?: SearchMode
  testRule?: TestRule
}

export const testSource = async ({
  source,
  keyword,
  qualityIntervalMs,
  qualityTimeoutMs,
  abortController,
  onProgress,
  testMode,
  searchMode = 'name',
  testRule = 'ignore',
}: TestSourceParams): Promise<SingleSourceTestResult> => {
  const totalStartTime = Date.now()
  const sourceTag = getSourceLogTag(source.id)
  const byId = searchMode === 'id'
  sourceTestLog.event(
    `========== [${source.name}] 开始测试 ==========`,
    `========== [${sourceTag}] 开始测试 ==========`
  )
  sourceTestLog.event(
    byId ? `按歌曲 ID 测试: "${keyword}"` : `搜索关键词: "${keyword}"`,
    byId ? `按 ID 测试: "${keyword}"` : `搜索关键词: "${keyword}"`
  )

  const sourceApis = global.lx.apis?.[source.id]
  const isSupported =
    (global.lx.qualityList?.[source.id]?.length ?? 0) > 0 || !!sourceApis?.getMusicUrl
  if (!isSupported) {
    sourceTestLog.event(
      `[${source.name}] 当前音源不支持该平台，跳过测试`,
      `[${sourceTag}] 不支持该平台，跳过测试`
    )
    return {
      delay: Date.now() - totalStartTime,
      maxQuality: null,
      message: '不支持该平台',
      success: false,
      searchedSong: '',
    }
  }

  let songDisplay = ''
  try {
    const sdk = musicSdk[source.id]
    if (!sdk) {
      log.error(`APP sdk_not_found platform=${source.id} stage=test_init reason=not_found`)
      throw new Error(`平台 ${source.name} SDK不存在`)
    }

    if (!byId && !sdk.musicSearch) {
      log.error(
        `APP search_api_unsupported platform=${source.id} stage=test_init reason=unsupported`
      )
      throw new Error(`${source.name} 不支持搜索接口`)
    }

    if (!sdk.getMusicUrl) {
      throw new Error(`${source.name} 不支持播放接口`)
    }

    let songInfo: any
    let searchNote: string
    if (byId) {
      const byIdSong = await songByIdForTest(source.id, keyword, sourceTag)
      songInfo = byIdSong.item
      searchNote = 'ID 匹配'
      songDisplay = byIdSong.display
      sourceTestLog.event(
        `[${source.name}] 按 ID 取到歌曲: ${songDisplay}`,
        `[${sourceTag}] 按 ID 取歌: ${songDisplay}`
      )
    } else {
      let matched: MatchedSong
      try {
        matched = await searchSongForTest(source.id, keyword, sourceTag)
      } catch (searchError: any) {
        if (searchError.message === SEARCH_TIMEOUT_ERROR) {
          return {
            delay: Date.now() - totalStartTime,
            maxQuality: null,
            message: '调用搜索失败非音源问题',
            success: false,
            searchedSong: '',
          }
        }
        throw new Error(`搜索接口调用失败: ${searchError.message}`)
      }

      songInfo = matched.item
      const matchedName =
        songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
      const matchedSinger =
        songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
      if (!matchedName) {
        throw new Error('无法解析歌曲信息')
      }
      const singerText = Array.isArray(matchedSinger)
        ? matchedSinger
            .map((one: any) => one?.name ?? one)
            .filter(Boolean)
            .join('、')
        : String(matchedSinger)
      songDisplay = `${matchedName} - ${singerText}`
      searchNote = `匹配度: ${matched.label}`
      sourceTestLog.event(
        `[${source.name}] 找到歌曲: ${songDisplay}（${searchNote}）`,
        `[${sourceTag}] 找到歌曲: ${songDisplay}（${matched.label}）`
      )
    }

    const songId = songInfo.songmid || songInfo.id || songInfo.songId || songInfo.musicId || ''

    const musicInfoForApi = buildMusicInfo(songInfo, source.id)
    const oldMusicInfo = buildOldMusicInfo(songInfo, source.id, musicInfoForApi)

    if (source.id === 'wy' && !byId) {
      await enrichWyQuality(oldMusicInfo, songId)
    }

    if (source.id === 'qs' && !byId) {
      await enrichQsQuality(oldMusicInfo, musicInfoForApi)
    }

    const { qualitySizes, qualitySizesNum } = extractQualitySizes(oldMusicInfo._types)
    sourceTestLog.event(
      `[${source.name}] 元数据音质: ${JSON.stringify(qualitySizes)}`,
      `[${sourceTag}] 元数据音质: ${JSON.stringify(qualitySizes)}`
    )
    sourceTestLog.event(
      `[${source.name}] ========== 开始测试音质 ==========`,
      `[${sourceTag}] ========== 测试开始 ==========`
    )

    let maxQuality: string | null = null
    const qualityResults: Record<string, QualityResult> = {}
    const detectedQualities: Record<string, { url: string; time: number }> = {}
    const encryptedWarnings: string[] = []
    const permissionWarnings: string[] = []
    let aborted = false
    const skippedQualities = new Set<string>()

    for (let i = 0; i < qualityLevels.length; i++) {
      if (abortController?.signal.aborted) {
        aborted = true
        break
      }

      const quality = qualityLevels[i]
      if (testRule === 'ignore' && SOURCE_IGNORED_QUALITIES[source.id]?.includes(quality)) {
        skippedQualities.add(quality)
        continue
      }
      const qualityStartTime = Date.now()

      if (i > 0) {
        await sleep(qualityIntervalMs)
      }

      if (abortController?.signal.aborted) {
        aborted = true
        break
      }

      try {
        sourceTestLog.event(
          `[${source.name}] 尝试音质: ${quality}`,
          `[${sourceTag}] 尝试音质: ${quality}`
        )
        onProgress?.(`正在测试：${quality}`)

        let url = ''
        try {
          url = await getMusicUrlWithTimeout(musicInfoForApi, quality, qualityTimeoutMs)
        } catch (apiError: unknown) {
          const errorMsg =
            apiError instanceof Error ? apiError.message : String(apiError || '未知错误')
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: API调用失败: ${errorMsg}`,
            `[${sourceTag}]   [FAIL] ${quality}: ${errorMsg.includes('音质请求超时') ? errorMsg : '获取 URL 失败'}`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'api',
            error: errorMsg,
            time: Date.now() - qualityStartTime,
          }
          continue
        }

        const qualityEndTime = Date.now()
        const qualityTime = qualityEndTime - qualityStartTime

        if (!url) {
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: api_returned_empty_result [elapsed=${qualityTime}ms]`,
            `[${sourceTag}] fetch_url_failed`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'url-invalid',
            error: '接口返回空结果',
            time: qualityTime,
          }
          continue
        }

        if (!isValidMusicUrl(url)) {
          qualityResults[quality] = {
            success: false,
            reason: 'url-invalid',
            error: 'URL无效',
            time: qualityTime,
          }
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: URL无效`,
            `[${sourceTag}] 获取 URL 失败`
          )
          continue
        }

        let actualQualityFromUrl: string = quality
        let actualSizeRounded: number | null = null
        let actualSizeMB: number | null = null
        let contentTypeExt = ''
        let realFileName = ''
        let urlExt = ''

        if (Object.keys(qualitySizesNum).length === 0) {
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 无元数据，无法验证实际音质`,
            `[${sourceTag}]   [FAIL] ${quality}: 无元数据`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'no-metadata',
            error: '无元数据，无法验证实际音质',
            time: qualityTime,
            url,
          }
          continue
        }

        try {
          const { response: probeResponse, contentLength } = await probeAudioUrl(url, sourceTag)
          const contentType = probeResponse.headers.get('content-type')

          const contentDisposition = probeResponse.headers.get('content-disposition')
          realFileName = getRealFileName(contentDisposition)
          contentTypeExt = getContentTypeExt(contentType)
          urlExt = resolveUrlExt(realFileName, url, contentTypeExt)

          if (probeResponse.status >= 400) {
            const errorMsg = `${probeResponse.status} ${probeResponse.statusText || 'Error'}`
            const isPermission = probeResponse.status === 401 || probeResponse.status === 403
            if (isPermission) permissionWarnings.push(`${getQualityLabel(quality)} --> ${errorMsg}`)
            sourceTestLog.event(
              `[${source.name}]   [WARN] ${quality}: ${errorMsg}`,
              `[${sourceTag}] 获取 URL 失败`
            )
            qualityResults[quality] = {
              success: false,
              reason: isPermission ? 'permission' : 'api',
              error: errorMsg,
              time: qualityTime,
              url,
            }
            continue
          }

          if (!contentLength || contentLength === '0') {
            sourceTestLog.event(
              `[${source.name}]   [INFO] ${quality}: 音频探测无法获取文件大小(status=${probeResponse.status})`,
              `[${sourceTag}] 获取 URL 失败`
            )
            sourceTestLog.event(`[${source.name}]   [URL] ${url}`, `[${sourceTag}] 获取 URL 失败`)

            if (probeResponse.status === 403) {
              permissionWarnings.push(`${getQualityLabel(quality)} --> 403`)
            }

            const noSizeError =
              probeResponse.status === 403
                ? '无权限（403），无法获取文件大小'
                : '无法获取文件大小，验证跳过'
            qualityResults[quality] = {
              success: false,
              reason: probeResponse.status === 403 ? 'permission' : 'no-size',
              error: noSizeError,
              time: qualityTime,
              url,
              actualFormat: urlExt,
            }
            sourceTestLog.event(
              `[${source.name}]   [FAIL] ${quality}: ${noSizeError}`,
              `[${sourceTag}]   [FAIL] ${quality}: ${noSizeError}`
            )
            continue
          }

          actualSizeMB = parseInt(contentLength) / (1024 * 1024)
          actualSizeRounded = Math.round(actualSizeMB * 100) / 100
        } catch (err: unknown) {
          const errorMessage = err instanceof Error ? err.message : String(err)
          sourceTestLog.event(
            `[${source.name}]   [ERROR] ${quality}: ${errorMessage} | URL: ${url}`,
            `[${sourceTag}] 获取 URL 失败`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'api',
            error: '获取文件信息失败',
            time: qualityTime,
            url,
          }
          continue
        }

        if (actualSizeMB !== null && actualSizeMB <= NON_AUDIO_MAX_SIZE_MB) {
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 接口返回的不是音频（实测 ${actualSizeRounded?.toFixed(2)}MB）`,
            `[${sourceTag}]   [FAIL] ${quality}: 不是音频文件`
          )
          sourceTestLog.event(
            `[${source.name}]   [URL] ${url}`,
            `[${sourceTag}]   [FAIL] ${quality}: 不是音频文件`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'not-audio',
            error: '接口返回的不是音频（无有效直链）',
            time: qualityTime,
            url,
            actualFormat: urlExt,
          }
          continue
        }

        if (
          source.id === 'kw' &&
          actualSizeMB !== null &&
          actualSizeMB < KW_ANTI_THEFT_MAX_SIZE_MB
        ) {
          qualityResults[quality] = {
            success: false,
            reason: 'anti-theft',
            error: '防盗打击链',
            time: qualityTime,
            url,
            actualSize: actualSizeRounded ?? undefined,
          }
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 防盗打击链(大小: ${actualSizeRounded?.toFixed(2)}MB)`,
            `[${sourceTag}]   [FAIL] ${quality}: 防盗打击链`
          )
          continue
        }

        const isDecryptedLocal = source.id === 'qs' && url.startsWith('file://')
        const match = isDecryptedLocal
          ? { matchedQualities: [quality], matchedQuality: quality, closestQuality: null }
          : matchQualityBySize(actualSizeRounded ?? 0, qualitySizesNum, SIZE_ERROR_MB, quality)
        if (isDecryptedLocal) {
          sourceTestLog.info(
            `[${source.name}]   [INFO] ${quality}: CENC 加密档已解谜本地文件，跳过大小匹配`,
            `[${sourceTag}]   ${quality}: 加密档已解密`
          )
        }
        const unplayableReason = classifyPlayability(urlExt)
        const tierLabel = match.matchedQuality
          ? `确认 ${getQualityLabel(match.matchedQuality)}`
          : match.closestQuality
            ? `疑似 ${getQualityLabel(match.closestQuality)}`
            : match.matchedQualities.length > 1
              ? `多档同命中(${match.matchedQualities.join(',')})`
              : '无法匹配任何档位'
        const sizeDetail = `大小: ${actualSizeRounded?.toFixed(2) ?? '未知'}MB | 预期: ${qualitySizes[quality] || '未知'}`

        if (unplayableReason) {
          const encrypted = isEncryptedFormat(urlExt)
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: ${unplayableReason}｜档位=${tierLabel}`,
            `[${sourceTag}]   [FAIL] ${quality}: ${encrypted ? '加密格式' : '不可播放'}`
          )
          sourceTestLog.event(
            `[${source.name}]   [URL] ${url}`,
            `[${sourceTag}]   ${quality}: ${unplayableReason}`
          )
          sourceTestLog.compact(
            `[${sourceTag}] 音质: ${tierLabel} | 可播性: ${unplayableReason} | 类型: ${urlExt} | ${sizeDetail}`
          )
          qualityResults[quality] = {
            success: false,
            reason: 'unplayable',
            error: encrypted
              ? `加密格式(${urlExt})，该文件无法播放`
              : `不可播放(${unplayableReason})`,
            time: qualityTime,
            url,
            actualFormat: urlExt,
            encrypted,
            encryptedExt: urlExt,
            unplayableReason,
            matchedQuality: match.matchedQuality,
            suspected: match.closestQuality ?? undefined,
            actualQuality: match.matchedQuality ?? match.closestQuality ?? undefined,
            actualSize: actualSizeRounded ?? undefined,
            expectedSize: qualitySizesNum[match.matchedQuality ?? match.closestQuality ?? quality],
          }
          encryptedWarnings.push(
            `${getQualityLabel(quality)} --> ${unplayableReason}（${tierLabel}）`
          )
          continue
        }

        const urlExtFinal = urlExt
        sourceTestLog.info(`[${source.name}]   [URL] ${url}`)

        if (match.matchedQuality) {
          const isQualityMatch = match.matchedQuality === quality
          if (isQualityMatch) {
            qualityResults[quality] = {
              success: true,
              url,
              time: qualityTime,
              actualFormat: urlExtFinal,
              matchedQuality: quality,
            }
            maxQuality = quality
            sourceTestLog.event(
              `[${source.name}]   [OK] ${quality}: 匹配`,
              `[${sourceTag}]   [OK] ${quality}: 匹配`
            )
            sourceTestLog.compact(
              `[${sourceTag}] 音质: ${quality} | 类型: ${urlExtFinal} | ${sizeDetail}`
            )
            if (testMode !== 'full') break
            continue
          }
          actualQualityFromUrl = match.matchedQuality
          qualityResults[quality] = {
            success: false,
            reason: 'mismatch',
            error: `不匹配，实际=${actualQualityFromUrl}`,
            time: qualityTime,
            url,
            actualFormat: urlExtFinal,
            matchedQuality: match.matchedQuality,
            actualQuality: actualQualityFromUrl,
            actualSize: actualSizeRounded ?? undefined,
            expectedSize: qualitySizesNum[actualQualityFromUrl],
          }
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 不匹配(请求: ${quality}, 实际: ${actualQualityFromUrl})`,
            `[${sourceTag}]   [FAIL] ${quality}: 降级 ${getQualityLabel(actualQualityFromUrl)}`
          )
          sourceTestLog.compact(
            `[${sourceTag}] 音质: ${actualQualityFromUrl} | 类型: ${urlExtFinal} | ${sizeDetail}`
          )
          const actualPriority = qualityPriority[actualQualityFromUrl] || 0
          const requestedPriority = qualityPriority[quality] || 0
          if (actualPriority > requestedPriority && !detectedQualities[actualQualityFromUrl]) {
            detectedQualities[actualQualityFromUrl] = { url, time: qualityTime }
          }
          continue
        }

        const unmatchedReason =
          match.matchedQualities.length > 1
            ? `大小同时匹配多个档位: ${match.matchedQualities.join(', ')}`
            : '无法匹配任何档位'
        qualityResults[quality] = {
          success: false,
          reason: 'no-match',
          error: unmatchedReason,
          time: qualityTime,
          url,
          actualFormat: urlExtFinal,
          suspected: match.closestQuality ?? undefined,
          actualSize: actualSizeRounded ?? undefined,
        }
        sourceTestLog.event(
          `[${source.name}]   [FAIL] ${quality}: ${match.closestQuality ? `疑似${getQualityLabel(match.closestQuality)}` : unmatchedReason}(${sizeDetail})`,
          `[${sourceTag}]   [FAIL] ${quality}: ${match.closestQuality ? `疑似${getQualityLabel(match.closestQuality)}` : unmatchedReason}`
        )
        sourceTestLog.compact(
          `[${sourceTag}] 音质: ${match.closestQuality ? `疑似${match.closestQuality}` : '无法匹配'} | 类型: ${urlExtFinal} | ${sizeDetail}`
        )
        if (match.closestQuality && !detectedQualities[`suspected_${match.closestQuality}`]) {
          detectedQualities[`suspected_${match.closestQuality}`] = { url, time: qualityTime }
        }
        continue
      } catch (qualityError: unknown) {
        const errorMessage =
          qualityError instanceof Error ? qualityError.message : String(qualityError || '未知错误')

        if (isRateLimitError(errorMessage)) {
          qualityResults[quality] = {
            success: false,
            reason: 'rate-limit',
            error: errorMessage,
            time: Date.now() - qualityStartTime,
          }
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 请求频率超限，测试终止`,
            `[${sourceTag}]   [FAIL] ${quality}: 请求频率超限`
          )
          break
        }

        qualityResults[quality] = {
          success: false,
          reason: 'unknown',
          error: errorMessage,
          time: Date.now() - qualityStartTime,
        }
        sourceTestLog.event(
          `[${source.name}]   [FAIL] ${quality}: ${errorMessage}`,
          `[${sourceTag}]   [FAIL] ${quality}: ${errorMessage}`
        )
        continue
      }
    }

    const totalDelay = Date.now() - totalStartTime
    const detectionResults = buildDetectionResults(qualityResults)
    const downgradeIssues = detectionResults.downgradeIssues
    const pluginBugIssues = detectionResults.pluginBugIssues
    const typeDowngradeWarnings = detectionResults.typeDowngradeWarnings

    if (testMode === 'full') {
      for (const q of qualityLevels) {
        if (qualityResults[q]?.success) {
          maxQuality = q
          break
        }
      }
    }

    if (!maxQuality && Object.keys(detectedQualities).length > 0) {
      const { quality: highestDetectedQuality, isSuspected } =
        pickHighestDetectedQuality(detectedQualities)
      if (highestDetectedQuality) {
        maxQuality = isSuspected ? `suspected_${highestDetectedQuality}` : highestDetectedQuality
      }
    }

    const qualityLabel = maxQuality?.startsWith('suspected_')
      ? `疑似${getQualityLabel(maxQuality.replace('suspected_', ''))}`
      : maxQuality
        ? getQualityLabel(maxQuality)
        : '未知'

    sourceTestLog.info(`[${source.name}] ========== highest_quality_match_diagnosis ==========`)
    for (const q of qualityLevels) {
      const result = qualityResults[q]
      if (!result) sourceTestLog.info(`[${source.name}]   ${q}: untested`)
      else if (result.success)
        sourceTestLog.info(
          `[${source.name}]   ${q}: ✓ 通过 (格式=${result.actualFormat || '未知'})`
        )
      else
        sourceTestLog.info(
          `[${source.name}]   ${q}: ✗ ${result.reason || 'unknown'} ${result.error || ''}`
        )
    }
    sourceTestLog.info(`[${source.name}] maxQuality: ${maxQuality} / qualityLabel: ${qualityLabel}`)
    sourceTestLog.info(`[${source.name}] ==========================================`)

    downgradeIssues.forEach((issue) => sourceTestLog.info(`[${source.name}] [WARN] ${issue}`))
    typeDowngradeWarnings.forEach((warning) =>
      sourceTestLog.info(`[${source.name}] [WARN] type_downgrade: ${warning}`)
    )
    encryptedWarnings.forEach((warning) => sourceTestLog.info(`[${source.name}] [WARN] ${warning}`))
    permissionWarnings.forEach((warning) =>
      sourceTestLog.info(`[${source.name}] [WARN] ${warning}`)
    )

    const warnings = downgradeIssues.length > 0 ? downgradeIssues : undefined
    const encrypted = encryptedWarnings.length > 0 ? encryptedWarnings : undefined
    const pluginBugs = pluginBugIssues.length > 0 ? pluginBugIssues : undefined
    const typeDowngrades = typeDowngradeWarnings.length > 0 ? typeDowngradeWarnings : undefined
    const permissions = permissionWarnings.length > 0 ? permissionWarnings : undefined

    if (aborted) {
      const { fullResults, fullStats } = buildFullResults(qualityResults, skippedQualities)
      sourceTestLog.event(
        `[${source.name}] ========== 测试被终止（已测 ${qualityLevels.length - fullStats.unavailable} 档） ==========`,
        `[${sourceTag}] 测试被终止`
      )
      return {
        delay: totalDelay,
        maxQuality,
        message: '测试已终止',
        success: false,
        searchedSong: songDisplay,
        searchNote,
        fullResults,
        fullStats,
        warnings,
        encryptedWarnings: encrypted,
        pluginBugIssues: pluginBugs,
        typeDowngradeWarnings: typeDowngrades,
        permissionWarnings: permissions,
      }
    }

    if (testMode === 'full') {
      const { fullResults, fullStats } = buildFullResults(qualityResults, skippedQualities)
      const allErrors = qualityLevels
        .map((q) => qualityResults[q])
        .filter((r) => r && !r.success)
        .map((r) => r!.error || '')
      const errorMessage = summarizeFailure(allErrors, permissionWarnings)
      const isAllUnavailable =
        fullStats.unavailable > 0 && fullStats.unavailable === qualityLevels.length
      sourceTestLog.event(
        `[${source.name}] ========== 全量测试完成: 通过:${fullStats.pass} 降级:${fullStats.downgrade} 警告:${fullStats.warn} 错误:${fullStats.error} ==========`,
        `[${sourceTag}] 测试完成 | ${isAllUnavailable ? errorMessage : `最高音质: ${qualityLabel}`}`
      )
      return {
        delay: totalDelay,
        maxQuality,
        message: isAllUnavailable ? errorMessage : `实际最高音质: ${qualityLabel}`,
        success: fullStats.unavailable === 0,
        searchedSong: songDisplay,
        searchNote,
        fullResults,
        fullStats,
        warnings,
        encryptedWarnings: encrypted,
        pluginBugIssues: pluginBugs,
        typeDowngradeWarnings: typeDowngrades,
        permissionWarnings: permissions,
      }
    }

    if (!maxQuality) {
      const allErrors = Object.values(qualityResults).map((result) => result.error || '')
      const errorMessage = summarizeFailure(allErrors, permissionWarnings)
      sourceTestLog.event(
        `[${source.name}] ========== 测试完成: ${errorMessage} ==========`,
        `[${sourceTag}] 测试完成 | ${errorMessage}`
      )
      return {
        delay: totalDelay,
        maxQuality: null,
        message: errorMessage,
        success: false,
        searchedSong: songDisplay,
        searchNote,
        warnings,
        encryptedWarnings: encrypted,
        pluginBugIssues: pluginBugs,
        typeDowngradeWarnings: typeDowngrades,
        permissionWarnings: permissions,
      }
    }

    sourceTestLog.event(
      `[${source.name}] ========== 测试完成: 实际最高音质 ${qualityLabel} (${maxQuality}) ==========`,
      `[${sourceTag}] 测试完成 | 最高音质: ${qualityLabel}`
    )
    return {
      delay: totalDelay,
      maxQuality,
      message: `实际最高音质: ${qualityLabel}`,
      success: !maxQuality.startsWith('suspected_'),
      searchedSong: songDisplay,
      searchNote,
      warnings,
      encryptedWarnings: encrypted,
      pluginBugIssues: pluginBugs,
      typeDowngradeWarnings: typeDowngrades,
      permissionWarnings: permissions,
    }
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const totalDelay = Date.now() - totalStartTime
    sourceTestLog.event(
      `[${source.name}] ========== 测试失败: ${errorMessage} ==========`,
      `[${sourceTag}] 测试失败 | ${errorMessage}`
    )

    return {
      delay: totalDelay,
      maxQuality: null,
      message: errorMessage || '不支持该平台',
      success: false,
      searchedSong: songDisplay,
    }
  }
}
