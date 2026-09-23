import musicSdk from '@/utils/musicSdk'
import { log, sourceTestLog } from '@/utils/log'
import { getQualityLabel, getSourceLogTag, qualityLevels, qualityPriority, SIZE_ERROR_MB } from './constants'
import type { SourceId } from './constants'
import type { QualityResult, SingleSourceTestResult, TestMode } from './types'
import {
  buildMusicInfo,
  buildOldMusicInfo,
  clearUrlCacheAndRetry,
  enrichWyQuality,
  getMusicUrlWithTimeout,
  searchSongWithTimeout,
  SEARCH_TIMEOUT_ERROR,
} from './request'
import { getContentTypeExt, getRealFileName, probeAudioUrl } from './probe'
import {
  buildDetectionResults,
  buildFullResults,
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
  return new Promise(resolve => setTimeout(resolve, ms))
}
const KW_ANTI_THEFT_MAX_SIZE_MB = 0.2

export interface TestSourceParams {
  source: { id: SourceId; name: string }
  keyword: string
  qualityIntervalMs: number
  /** 音质请求超时（毫秒），由调度层从最新设置计算后传入 */
  qualityTimeoutMs: number
  abortController?: AbortController
  onProgress?: (msg: string) => void
  testMode?: TestMode
}

/**
 * 单音源完整测试编排：
 * 搜索歌曲 → 组装播放信息 → 逐音质档位取链接 → 探测文件 → 大小/格式匹配判定 → 归类汇总
 */
export const testSource = async ({
  source,
  keyword,
  qualityIntervalMs,
  qualityTimeoutMs,
  abortController,
  onProgress,
  testMode,
}: TestSourceParams): Promise<SingleSourceTestResult> => {
  const totalStartTime = Date.now()
  const sourceTag = getSourceLogTag(source.id)
  sourceTestLog.event(`========== [${source.name}] 开始测试 ==========`, `========== [${sourceTag}] 开始测试 ==========`)
  sourceTestLog.event(`搜索关键词: "${keyword}"`, `搜索关键词: "${keyword}"`)

  const sourceApis = global.lx.apis?.[source.id]
  const isSupported =
    (global.lx.qualityList?.[source.id]?.length ?? 0) > 0 ||
    !!sourceApis?.getMusicUrl
  if (!isSupported) {
    sourceTestLog.event(`[${source.name}] 当前音源不支持该平台，跳过测试`, `[${sourceTag}] 不支持该平台，跳过测试`)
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

    if (!sdk.musicSearch) {
      log.error(`APP search_api_unsupported platform=${source.id} stage=test_init reason=unsupported`)
      throw new Error(`${source.name} 不支持搜索接口`)
    }

    let searchResult
    try {
      searchResult = await searchSongWithTimeout(source.id, keyword)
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

    if (!searchResult?.list?.length) {
      throw new Error('搜索结果为空，该平台可能无此歌曲版权')
    }

    const songInfo = searchResult.list[0]

    const songName = songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
    const songSinger = songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
    const songId = songInfo.songmid || songInfo.id || songInfo.songId || songInfo.musicId || ''

    if (!songName) {
      throw new Error('无法解析歌曲信息')
    }

    songDisplay = `${songName} - ${songSinger}`
    sourceTestLog.event(`[${source.name}] 找到歌曲: ${songDisplay}`, `[${sourceTag}] 找到歌曲: ${songDisplay}`)

    if (!sdk.getMusicUrl) {
      throw new Error(`${source.name} 不支持播放接口`)
    }

    const musicInfoForApi = buildMusicInfo(songInfo, source.id)
    const oldMusicInfo = buildOldMusicInfo(songInfo, source.id, musicInfoForApi)

    if (source.id === 'wy') {
      await enrichWyQuality(oldMusicInfo, songId)
    }

    const { qualitySizes, qualitySizesNum } = extractQualitySizes(oldMusicInfo._types)
    sourceTestLog.event(`[${source.name}] 元数据音质: ${JSON.stringify(qualitySizes)}`, `[${sourceTag}] 元数据音质: ${JSON.stringify(qualitySizes)}`)
    sourceTestLog.event(`[${source.name}] ========== 开始测试音质 ==========`, `[${sourceTag}] ========== 测试开始 ==========`)

    let maxQuality: string | null = null
    const qualityResults: Record<string, QualityResult> = {}
    const detectedQualities: Record<string, { url: string; time: number }> = {}
    const encryptedWarnings: string[] = []
    const permissionWarnings: string[] = []

    for (let i = 0; i < qualityLevels.length; i++) {
      if (abortController?.signal.aborted) {
        throw new Error('测试被终止')
      }

      const quality = qualityLevels[i]
      const qualityStartTime = Date.now()

      if (i > 0) {
        await sleep(qualityIntervalMs)
      }

      if (abortController?.signal.aborted) {
        throw new Error('测试被终止')
      }

      try {
        sourceTestLog.event(`[${source.name}] 尝试音质: ${quality}`, `[${sourceTag}] 尝试音质: ${quality}`)
        onProgress?.(`正在测试：${quality}`)

        let result: { url: string } | null = null
        try {
          const url = await getMusicUrlWithTimeout(musicInfoForApi, quality, qualityTimeoutMs)
          result = { url, type: quality }
        } catch (apiError: unknown) {
          const errorMsg = apiError instanceof Error ? apiError.message : String(apiError || '未知错误')
          const compactError = errorMsg.includes('音质请求超时')
            ? `[${sourceTag}]   [FAIL] ${quality}: ${errorMsg}`
            : `[${sourceTag}] 获取 URL 失败`
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: API调用失败: ${errorMsg}`,
            compactError
          )
          qualityResults[quality] = { success: false, error: errorMsg, time: Date.now() - qualityStartTime }
          continue
        }

        const qualityEndTime = Date.now()
        const qualityTime = qualityEndTime - qualityStartTime

        if (!result) {
          sourceTestLog.event(`[${source.name}]   [FAIL] ${quality}: 接口返回空结果 [耗时${qualityTime}ms]`, `[${sourceTag}] 获取 URL 失败`)
          qualityResults[quality] = { success: false, error: '接口返回空结果', time: qualityTime }
          continue
        }

        const url = result?.url

        if (!isValidMusicUrl(url)) {
          qualityResults[quality] = { success: false, error: 'URL无效', time: qualityTime }
          sourceTestLog.event(`[${source.name}]   [FAIL] ${quality}: URL无效`, `[${sourceTag}] 获取 URL 失败`)
          continue
        }

        let actualQualityFromUrl = quality
        let actualSizeRounded: number | null = null
        let actualSizeMB: number | null = null
        let contentTypeExt = ''
        let realFileName = ''

        if (Object.keys(qualitySizesNum).length > 0) {
          try {
            const { response: probeResponse, contentLength } = await probeAudioUrl(url, sourceTag)
            const contentType = probeResponse.headers.get('content-type')

            const contentDisposition = probeResponse.headers.get('content-disposition')
            realFileName = getRealFileName(contentDisposition)
            contentTypeExt = getContentTypeExt(contentType)

            if (probeResponse.status >= 400) {
              const errorMsg = `${probeResponse.status} ${probeResponse.statusText || 'Error'}`
              permissionWarnings.push(`${getQualityLabel(quality)} --> ${errorMsg}`)
              sourceTestLog.event(`[${source.name}]   [WARN] ${quality}: ${errorMsg}`, `[${sourceTag}] 获取 URL 失败`)
              qualityResults[quality] = { success: false, error: errorMsg, time: qualityTime }
              continue
            }

            if (!contentLength || contentLength === '0') {
              sourceTestLog.event(`[${source.name}]   [INFO] ${quality}: 音频探测无法获取文件大小(status=${probeResponse.status})`, `[${sourceTag}] 获取 URL 失败`)
              sourceTestLog.event(`[${source.name}]   [URL] ${url}`, `[${sourceTag}] 获取 URL 失败`)

              if (probeResponse.status === 403) {
                permissionWarnings.push(`${getQualityLabel(quality)} --> 403`)
                sourceTestLog.event(`[${source.name}]   [WARN] ${quality}: 403 Forbidden - 无访问权限`, `[${sourceTag}] 获取 URL 失败`)
              } else {
                sourceTestLog.event(`[${source.name}]   [INFO] 可能URL过期，清除缓存重试...`, `[${sourceTag}] 首次获取 URL 失败`)
              }

              try {
                const newUrl = await clearUrlCacheAndRetry(musicInfoForApi, quality)
                result = { url: newUrl, type: quality }
                sourceTestLog.event(`[${source.name}]   [INFO] ${quality}: 重新获取URL成功`, `[${sourceTag}] 重试获取 URL 成功`)
                sourceTestLog.event(`[${source.name}]   [URL] ${newUrl}`, `[${sourceTag}] 重试获取 URL 成功`)
                const { contentLength: newContentLength } = await probeAudioUrl(newUrl, sourceTag)
                if (newContentLength && newContentLength !== '0') {
                  actualSizeMB = parseInt(newContentLength) / (1024 * 1024)
                  actualSizeRounded = Math.round(actualSizeMB * 100) / 100
                  sourceTestLog.event(`[${source.name}]   [INFO] ${quality}: 重新获取文件大小成功: ${actualSizeRounded.toFixed(2)}MB`, `[${sourceTag}] 获取 URL 成功`)
                }
              } catch (retryError) {
                sourceTestLog.event(`[${source.name}]   [INFO] ${quality}: 重新获取URL失败，跳过大小验证`, `[${sourceTag}] 重试获取 URL 失败`)
                sourceTestLog.event(`[${source.name}]   [URL] ${url}`, `[${sourceTag}] 重试获取 URL 失败`)
                actualQualityFromUrl = quality
              }
            } else {
              actualSizeMB = parseInt(contentLength) / (1024 * 1024)
              actualSizeRounded = Math.round(actualSizeMB * 100) / 100
            }

            if (actualSizeRounded !== null) {
              if (source.id === 'kw' && actualSizeMB !== null && actualSizeMB < KW_ANTI_THEFT_MAX_SIZE_MB) {
                qualityResults[quality] = {
                  success: false,
                  error: '防盗打击链',
                  time: qualityTime,
                  url,
                  actualSize: actualSizeRounded,
                }
                sourceTestLog.event(`[${source.name}]   [FAIL] ${quality}: 防盗打击链(大小: ${actualSizeRounded.toFixed(2)}MB)`, `[${sourceTag}]   [FAIL] ${quality}: 防盗打击链`)
                sourceTestLog.compact(`[${sourceTag}] 音质: ${quality} | 类型: ${contentTypeExt || 'unknown'} | 大小: ${actualSizeRounded.toFixed(2)}MB | 预期: ${qualitySizes[quality] || '未知'}`)
                continue
              }

              const { matchedQualities, matchedQuality, closestQuality } = matchQualityBySize(actualSizeRounded, qualitySizesNum, SIZE_ERROR_MB)
              if (matchedQuality) {
                actualQualityFromUrl = matchedQuality
              } else {
                const urlExtTemp = contentTypeExt || (url ? url.split('?')[0].split('.').pop() : '未知')
                if (closestQuality) {
                  const expectedSizeMB = qualitySizesNum[closestQuality].toFixed(2)
                  qualityResults[quality] = {
                    success: false,
                    error: `疑似${closestQuality}，实际=疑似${closestQuality}`,
                    time: qualityTime,
                    suspected: closestQuality,
                    url,
                    actualSize: actualSizeRounded,
                    expectedSize: qualitySizesNum[closestQuality],
                    actualFormat: urlExtTemp,
                  }
                  sourceTestLog.info(`[${source.name}]   [URL] ${url}`)
                  sourceTestLog.event(
                    `[${source.name}]   [SUSPECT] ${quality}: 大小接近疑似${getQualityLabel(closestQuality)}，仅供兼容性诊断，不作真实音质确认`,
                    `[${sourceTag}]   [FAIL] ${quality}: 疑似${getQualityLabel(closestQuality)}`
                  )
                  sourceTestLog.event(
                    `[${source.name}]   长度: ${url?.length || 0} | 音质: 疑似${getQualityLabel(closestQuality)} | 类型: ${urlExtTemp} | 大小: ${actualSizeRounded.toFixed(2)}MB | 预期: ${expectedSizeMB}`,
                    `[${sourceTag}] 音质: 疑似${getQualityLabel(closestQuality)} | 类型: ${urlExtTemp} | 大小: ${actualSizeRounded.toFixed(2)}MB | 预期: ${expectedSizeMB}`
                  )
                  if (!detectedQualities[`suspected_${closestQuality}`]) {
                    detectedQualities[`suspected_${closestQuality}`] = { url, time: qualityTime }
                  }
                  continue
                }
                const unmatchedReason = matchedQualities.length > 1
                  ? `大小同时匹配多个档位: ${matchedQualities.join(', ')}`
                  : '无法匹配任何档位'
                qualityResults[quality] = { success: false, error: unmatchedReason, time: qualityTime }
                sourceTestLog.event(
                  `[${source.name}]   [FAIL] ${quality}: ${unmatchedReason}(大小: ${actualSizeRounded.toFixed(2)}MB)`,
                  `[${sourceTag}]   [FAIL] ${quality}: ${unmatchedReason}`
                )
                sourceTestLog.compact(`[${sourceTag}] 音质: ${quality} | 类型: ${urlExtTemp || 'unknown'} | 大小: ${actualSizeRounded.toFixed(2)}MB | 预期: ${qualitySizes[quality] || '未知'}`)
                continue
              }
            }
          } catch (err: unknown) {
            const errorMessage = err instanceof Error ? err.message : String(err)
            sourceTestLog.event(`[${source.name}]   [ERROR] ${quality}: ${errorMessage} | URL: ${url}`, `[${sourceTag}] 获取 URL 失败`)
            qualityResults[quality] = { success: false, error: '获取文件信息失败', time: qualityTime }
            continue
          }
        }

        sourceTestLog.info(`[${source.name}]   URL: ${url}`)
        if (Object.keys(qualitySizesNum).length === 0) {
          sourceTestLog.compact(`[${sourceTag}] 获取 URL 成功`)
        }

        const expectedSize = qualitySizes[quality] || '未知'
        const urlExt = resolveUrlExt(realFileName, url, contentTypeExt)
        const qualitySummaryDetail = `[${source.name}]   长度: ${url?.length || 0} | 音质: ${actualQualityFromUrl} | 类型: ${urlExt} (文件名: ${realFileName || '无'}, URL: ${url?.split('?')[0]?.split('.').pop() || '无'}, Content-Type: ${contentTypeExt || '未知'}) | 大小: ${actualSizeRounded?.toFixed(2) || '未知'}MB | 预期: ${expectedSize}`
        const qualitySummaryCompact = `[${sourceTag}] 音质: ${actualQualityFromUrl} | 类型: ${urlExt} | 大小: ${actualSizeRounded?.toFixed(2) || '未知'}MB | 预期: ${expectedSize}`
        sourceTestLog.info(qualitySummaryDetail)

        if (isEncryptedFormat(urlExt)) {
          sourceTestLog.event(
            `[${source.name}]   [WARN] 检测到加密格式: ${urlExt}，该文件无法播放`,
            `[${sourceTag}]   [FAIL] ${quality}: 加密格式`
          )
          sourceTestLog.compact(qualitySummaryCompact)
          qualityResults[quality] = {
            success: false,
            error: `加密格式(${urlExt})，该文件无法播放`,
            time: qualityTime,
            encrypted: true,
            encryptedExt: urlExt,
            actualQuality: actualQualityFromUrl,
            actualFormat: urlExt,
          }
          encryptedWarnings.push(`${getQualityLabel(quality)} --> ${urlExt}`)
          continue
        }

        const isQualityMatch = actualQualityFromUrl === quality
        if (isQualityMatch) {
          qualityResults[quality] = { success: true, url, time: qualityTime, actualFormat: urlExt }
          maxQuality = quality
          sourceTestLog.event(
            `[${source.name}]   [OK] ${quality}: 匹配`,
            `[${sourceTag}]   [OK] ${quality}: 匹配`
          )
          sourceTestLog.compact(qualitySummaryCompact)
          if (testMode !== 'full') break
        } else {
          qualityResults[quality] = {
            success: false,
            error: `不匹配，实际=${actualQualityFromUrl}`,
            time: qualityTime,
            actualFormat: urlExt,
          }
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 不匹配(请求: ${quality}, 实际: ${actualQualityFromUrl})`,
            `[${sourceTag}]   [FAIL] ${quality}: 不匹配(实际: ${actualQualityFromUrl})`
          )
          sourceTestLog.compact(qualitySummaryCompact)
          const actualPriority = qualityPriority[actualQualityFromUrl] || 0
          const requestedPriority = qualityPriority[quality] || 0
          if (actualQualityFromUrl && actualPriority > requestedPriority && !detectedQualities[actualQualityFromUrl]) {
            detectedQualities[actualQualityFromUrl] = { url, time: qualityTime }
          }
          continue
        }
      } catch (qualityError: unknown) {
        const errorMessage = qualityError instanceof Error ? qualityError.message : String(qualityError)

        if (isRateLimitError(errorMessage)) {
          qualityResults[quality] = { success: false, error: errorMessage, time: Date.now() - qualityStartTime }
          const totalDelay = Date.now() - totalStartTime
          sourceTestLog.event(
            `[${source.name}]   [FAIL] ${quality}: 请求频率超限，测试终止`,
            `[${sourceTag}]   [FAIL] ${quality}: 请求频率超限`
          )
          if (testMode === 'full') {
            const partial = buildFullResults(qualityResults)
            for (const q of qualityLevels) {
              if (!partial.fullResults[q]) {
                partial.fullResults[q] = { passed: false, actual: '未测试', category: 'error' }
                partial.fullStats.error++
              }
            }
            return {
              delay: totalDelay,
              maxQuality: null,
              message: '请求频率超限，请稍后重试',
              success: false,
              searchedSong: songDisplay,
              fullResults: partial.fullResults,
              fullStats: partial.fullStats,
            }
          }
          return {
            delay: totalDelay,
            maxQuality: null,
            message: '请求频率超限，请稍后重试',
            success: false,
            searchedSong: songDisplay,
          }
        }

        qualityResults[quality] = { success: false, error: errorMessage, time: Date.now() - qualityStartTime }
        sourceTestLog.event(
          `[${source.name}]   [FAIL] ${quality}: ${errorMessage}`,
          `[${sourceTag}]   [FAIL] ${quality}: ${errorMessage}`
        )
        continue
      }
    }
    if (testMode === 'full') {
      for (const q of qualityLevels) {
        if (qualityResults[q]?.success) {
          maxQuality = q
          break
        }
      }
      sourceTestLog.event(
        `[${source.name}] 全量模式maxQuality修正: ${maxQuality} (通过档位:${qualityLevels.filter(q => qualityResults[q]?.success).join(',')})`,
        `[${sourceTag}] 测试完成 | 最高音质: ${maxQuality ? getQualityLabel(maxQuality) : '未知'}`
      )
    }


    const totalDelay = Date.now() - totalStartTime
    const detectionResults = buildDetectionResults(qualityResults)
    const downgradeIssues = detectionResults.downgradeIssues
    const pluginBugIssues = detectionResults.pluginBugIssues
    const typeDowngradeWarnings = detectionResults.typeDowngradeWarnings

    if (!maxQuality && Object.keys(detectedQualities).length > 0) {
      const { quality: highestDetectedQuality, isSuspected } = pickHighestDetectedQuality(detectedQualities)
      if (highestDetectedQuality) {
        maxQuality = isSuspected ? `suspected_${highestDetectedQuality}` : highestDetectedQuality
      }
    }

    const qualityLabel = maxQuality?.startsWith('suspected_')
      ? `疑似${getQualityLabel(maxQuality.replace('suspected_', ''))}`
      : maxQuality ? getQualityLabel(maxQuality) : '未知'

    sourceTestLog.info(`[${source.name}] ========== 最高音质匹配诊断 ==========`)
    sourceTestLog.info(`[${source.name}] 各档位测试结果:`)
    for (const q of qualityLevels) {
      const result = qualityResults[q]
      if (!result) sourceTestLog.info(`[${source.name}]   ${q}: 未测试`)
      else if (result.success) sourceTestLog.info(`[${source.name}]   ${q}: ✓ 通过 (格式=${result.actualFormat || '未知'})`)
      else sourceTestLog.info(`[${source.name}]   ${q}: ✗ ${result.error}`)
    }
    sourceTestLog.info(`[${source.name}] detectedQualities: ${JSON.stringify(detectedQualities)}`)
    sourceTestLog.info(`[${source.name}] maxQuality原始值: ${maxQuality}`)
    sourceTestLog.info(`[${source.name}] qualityLabel: ${qualityLabel}`)
    sourceTestLog.info(`[${source.name}] ==========================================`)

    downgradeIssues.forEach(issue => sourceTestLog.info(`[${source.name}] [WARN] ${issue}`))
    typeDowngradeWarnings.forEach(warning => sourceTestLog.info(`[${source.name}] [WARN] 类型降级: ${warning}`))
    encryptedWarnings.forEach(warning => sourceTestLog.info(`[${source.name}] [WARN] ${warning}`))
    if (permissionWarnings.length > 0) {
      sourceTestLog.info(`[${source.name}] [WARN] 权限警告`)
      permissionWarnings.forEach(warning => sourceTestLog.info(`[${source.name}] [WARN] ${warning}`))
    }

    if (!maxQuality) {
      const allErrors = Object.values(qualityResults).map(result => result.error || '')
      const errorMessage = summarizeFailure(allErrors, permissionWarnings)
      sourceTestLog.event(
        `[${source.name}] ========== 测试完成: ${errorMessage} ==========`,
        `[${sourceTag}] 测试完成 | ${errorMessage}`
      )

      if (testMode === 'full') {
        const { fullResults, fullStats } = buildFullResults(qualityResults)
        sourceTestLog.info(`[${source.name}] ========== 全量测试完成: 通过:${fullStats.pass} 警告:${fullStats.warn} 错误:${fullStats.error} ==========`)
        return {
          delay: totalDelay,
          maxQuality: null,
          message: fullStats.error === qualityLevels.length ? errorMessage : `实际最高音质: ${qualityLabel}`,
          success: fullStats.error === 0,
          searchedSong: songDisplay,
          fullResults,
          fullStats,
        }
      }

      return {
        delay: totalDelay,
        maxQuality: null,
        message: errorMessage,
        success: false,
        searchedSong: songDisplay,
        warnings: downgradeIssues.length > 0 ? downgradeIssues : undefined,
        encryptedWarnings: encryptedWarnings.length > 0 ? encryptedWarnings : undefined,
        pluginBugIssues: pluginBugIssues.length > 0 ? pluginBugIssues : undefined,
        typeDowngradeWarnings: typeDowngradeWarnings.length > 0 ? typeDowngradeWarnings : undefined,
        permissionWarnings: permissionWarnings.length > 0 ? permissionWarnings : undefined,
      }
    }

    sourceTestLog.event(
      `[${source.name}] ========== 测试完成: 实际最高音质 ${qualityLabel} (${maxQuality}) ==========`,
      `[${sourceTag}] 测试完成 | 最高音质: ${qualityLabel}`
    )
    if (testMode === 'full') {
      const { fullResults, fullStats } = buildFullResults(qualityResults)
      sourceTestLog.info(`[${source.name}] ========== 全量测试完成: 通过:${fullStats.pass} 警告:${fullStats.warn} 错误:${fullStats.error} ==========`)
      return {
        delay: totalDelay,
        maxQuality,
        message: `实际最高音质: ${qualityLabel}`,
        success: fullStats.error === 0,
        searchedSong: songDisplay,
        fullResults,
        fullStats,
      }
    }

    return {
      delay: totalDelay,
      maxQuality,
      message: `实际最高音质: ${qualityLabel}`,
      success: true,
      searchedSong: songDisplay,
      warnings: downgradeIssues.length > 0 ? downgradeIssues : undefined,
      encryptedWarnings: encryptedWarnings.length > 0 ? encryptedWarnings : undefined,
      pluginBugIssues: pluginBugIssues.length > 0 ? pluginBugIssues : undefined,
      typeDowngradeWarnings: typeDowngradeWarnings.length > 0 ? typeDowngradeWarnings : undefined,
      permissionWarnings: permissionWarnings.length > 0 ? permissionWarnings : undefined,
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
