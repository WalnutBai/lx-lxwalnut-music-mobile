import musicSdk from '@/utils/musicSdk'
import { log, sourceTestLog } from '@/utils/log'
import { getQualityLabel, qualityLevels, qualityPriority, SIZE_ERROR_MB } from './constants'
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
  sourceTestLog.info(`========== [${source.name}] 开始测试 ==========`)
  sourceTestLog.info(`搜索关键词: "${keyword}"`)

  const sourceApis = global.lx.apis?.[source.id]
  const isSupported =
    (global.lx.qualityList?.[source.id]?.length ?? 0) > 0 ||
    !!sourceApis?.getMusicUrl
  if (!isSupported) {
    sourceTestLog.info(`[${source.name}] 当前音源不支持该平台，跳过测试`)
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
      log.error(`[${source.name}] 错误: 未找到平台SDK`)
      throw new Error(`平台 ${source.name} SDK不存在`)
    }

    if (!sdk.musicSearch) {
      log.error(`[${source.name}] 错误: 该平台不支持搜索接口`)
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
    sourceTestLog.info(`[${source.name}] 找到歌曲: ${songDisplay}`)

    if (!sdk.getMusicUrl) {
      throw new Error(`${source.name} 不支持播放接口`)
    }

    const musicInfoForApi = buildMusicInfo(songInfo, source.id)
    const oldMusicInfo = buildOldMusicInfo(songInfo, source.id, musicInfoForApi)

    if (source.id === 'wy') {
      await enrichWyQuality(oldMusicInfo, songId)
    }

    const { qualitySizes, qualitySizesNum } = extractQualitySizes(oldMusicInfo._types)
    sourceTestLog.info(`[${source.name}] 元数据音质: ${JSON.stringify(qualitySizes)}`)
    sourceTestLog.info(`[${source.name}] ========== 开始测试音质 ==========`)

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
        sourceTestLog.info(`[${source.name}] 尝试音质: ${quality}`)
        onProgress?.(`正在测试：${quality}`)

        let result: { url: string } | null = null
        try {
          const url = await getMusicUrlWithTimeout(musicInfoForApi, quality, qualityTimeoutMs)
          result = { url, type: quality }
        } catch (apiError: any) {
          const errorMsg = apiError?.message || apiError?.toString() || JSON.stringify(apiError) || '未知错误'
          sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: API调用失败: ${errorMsg}`)
          qualityResults[quality] = { success: false, error: errorMsg, time: Date.now() - qualityStartTime }
          continue
        }

        const qualityEndTime = Date.now()
        const qualityTime = qualityEndTime - qualityStartTime

        if (!result) {
          sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: 接口返回空结果 [耗时${qualityTime}ms]`)
          qualityResults[quality] = { success: false, error: '接口返回空结果', time: qualityTime }
          continue
        }

        const url = result?.url

        if (!isValidMusicUrl(url)) {
          qualityResults[quality] = { success: false, error: 'URL无效', time: qualityTime }
          sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: URL无效`)
          continue
        }

        let actualQualityFromUrl = quality
        let actualSizeRounded: number | null = null
        let contentTypeExt = ''
        let realFileName = ''

        if (Object.keys(qualitySizesNum).length > 0) {
          try {
            const { response: probeResponse, contentLength } = await probeAudioUrl(url)
            const contentType = probeResponse.headers.get('content-type')

            const contentDisposition = probeResponse.headers.get('content-disposition')
            realFileName = getRealFileName(contentDisposition)
            contentTypeExt = getContentTypeExt(contentType)

            if (probeResponse.status >= 400) {
              const errorMsg = `${probeResponse.status} ${probeResponse.statusText || 'Error'}`
              permissionWarnings.push(`${getQualityLabel(quality)} --> ${errorMsg}`)
              sourceTestLog.info(`[${source.name}]   [WARN] ${quality}: ${errorMsg}`)
              qualityResults[quality] = { success: false, error: errorMsg, time: qualityTime }
              continue
            }

            if (!contentLength || contentLength === '0') {
              sourceTestLog.info(`[${source.name}]   [INFO] ${quality}: 音频探测无法获取文件大小(status=${probeResponse.status})`)
              sourceTestLog.info(`[${source.name}]   [URL] ${url}`)

              if (probeResponse.status === 403) {
                permissionWarnings.push(`${getQualityLabel(quality)} --> 403`)
                sourceTestLog.info(`[${source.name}]   [WARN] ${quality}: 403 Forbidden - 无访问权限`)
              } else {
                sourceTestLog.info(`[${source.name}]   [INFO] 可能URL过期，清除缓存重试...`)
              }

              try {
                const newUrl = await clearUrlCacheAndRetry(musicInfoForApi, quality)
                result = { url: newUrl, type: quality }
                sourceTestLog.info(`[${source.name}]   [INFO] ${quality}: 重新获取URL成功`)
                sourceTestLog.info(`[${source.name}]   [URL] ${newUrl}`)
                const { contentLength: newContentLength } = await probeAudioUrl(newUrl)
                if (newContentLength && newContentLength !== '0') {
                  const actualSizeMB = parseInt(newContentLength) / (1024 * 1024)
                  actualSizeRounded = Math.round(actualSizeMB * 100) / 100
                  sourceTestLog.info(`[${source.name}]   [INFO] ${quality}: 重新获取文件大小成功: ${actualSizeRounded.toFixed(2)}MB`)
                }
              } catch (retryError) {
                sourceTestLog.info(`[${source.name}]   [INFO] ${quality}: 重新获取URL失败，跳过大小验证`)
                sourceTestLog.info(`[${source.name}]   [URL] ${url}`)
                actualQualityFromUrl = quality
              }
            } else {
              const actualSizeMB = parseInt(contentLength) / (1024 * 1024)
              actualSizeRounded = Math.round(actualSizeMB * 100) / 100
            }

            if (actualSizeRounded !== null) {
              const { matchedQualities, matchedQuality, closestQuality } = matchQualityBySize(actualSizeRounded, qualitySizesNum, SIZE_ERROR_MB)

              if (matchedQuality) {
                actualQualityFromUrl = matchedQuality
              } else {
                const urlExtTemp = contentTypeExt || (url ? url.split('?')[0].split('.').pop() : '未知')

                if (closestQuality) {
                  const expectedSizeMB = qualitySizesNum[closestQuality].toFixed(2)
                  sourceTestLog.info(`[${source.name}]   [URL] ${url}`)
                  sourceTestLog.info(`[${source.name}]   长度: ${url?.length || 0} | 音质: 疑似${getQualityLabel(closestQuality)} | 类型: ${urlExtTemp} | 大小: ${actualSizeRounded.toFixed(2)}MB | 预期: ${expectedSizeMB}MB`)
                  sourceTestLog.info(`[${source.name}]   [SUSPECT] ${quality}: 大小接近疑似${getQualityLabel(closestQuality)}，仅供兼容性诊断，不作真实音质确认`)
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
                  if (!detectedQualities[`suspected_${closestQuality}`]) {
                    detectedQualities[`suspected_${closestQuality}`] = { url, time: qualityTime }
                  }
                  continue
                }

                const unmatchedReason = matchedQualities.length > 1
                  ? `大小同时匹配多个档位: ${matchedQualities.join(', ')}`
                  : '大小未匹配任何元数据档位'
                qualityResults[quality] = { success: false, error: unmatchedReason, time: qualityTime }
                sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: ${unmatchedReason}(大小: ${actualSizeRounded.toFixed(2)}MB)`)
                continue
              }
            }
          } catch (err: any) {
            sourceTestLog.info(`[${source.name}]   [ERROR] ${quality}: ${err?.message || String(err)} | URL: ${url}`)
            qualityResults[quality] = { success: false, error: '获取文件信息失败', time: qualityTime }
            sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: 获取文件信息失败`)
            sourceTestLog.info(`[${source.name}]   [URL] ${url}`)
            continue
          }
        }

        sourceTestLog.info(`[${source.name}]   URL: ${url}`)
        const expectedSize = qualitySizes[quality] || '未知'

        const urlExt = resolveUrlExt(realFileName, url, contentTypeExt)

        sourceTestLog.info(`[${source.name}]   长度: ${url?.length || 0} | 音质: ${actualQualityFromUrl} | 类型: ${urlExt} (文件名: ${realFileName || '无'}, URL: ${url?.split('?')[0]?.split('.').pop() || '无'}, Content-Type: ${contentTypeExt || '未知'}) | 大小: ${actualSizeRounded?.toFixed(2) || '未知'}MB | 预期: ${expectedSize}`)

        if (isEncryptedFormat(urlExt)) {
          sourceTestLog.info(`[${source.name}]   [WARN] 检测到加密格式: ${urlExt}，该文件无法播放`)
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
          qualityResults[quality] = { success: true, url: url, time: qualityTime, actualFormat: urlExt }
          maxQuality = quality
          sourceTestLog.info(`[${source.name}]   [OK] ${quality}: 匹配`)
          if (testMode !== 'full') break
        } else {
          qualityResults[quality] = { success: false, error: `不匹配，实际=${actualQualityFromUrl}`, time: qualityTime, actualFormat: urlExt }
          sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: 不匹配(请求: ${quality}, 实际: ${actualQualityFromUrl})`)
          const actualPriority = qualityPriority[actualQualityFromUrl] || 0
          const requestedPriority = qualityPriority[quality] || 0
          if (actualQualityFromUrl && actualPriority > requestedPriority && !detectedQualities[actualQualityFromUrl]) {
            detectedQualities[actualQualityFromUrl] = { url: url, time: qualityTime }
          }
          continue
        }
      } catch (qualityError: any) {
        const errorMessage = qualityError.message || '未知错误'

        if (isRateLimitError(errorMessage)) {
          qualityResults[quality] = { success: false, error: errorMessage, time: Date.now() - qualityStartTime }
          const totalDelay = Date.now() - totalStartTime
          sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: 请求频率超限，测试终止`)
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
        sourceTestLog.info(`[${source.name}]   [FAIL] ${quality}: ${errorMessage}`)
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
      sourceTestLog.info(`[${source.name}] 全量模式maxQuality修正: ${maxQuality} (通过档位:${qualityLevels.filter(q => qualityResults[q]?.success).join(',')})`)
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

    let qualityLabel: string
    if (maxQuality?.startsWith('suspected_')) {
      const actualQuality = maxQuality.replace('suspected_', '')
      qualityLabel = `疑似${getQualityLabel(actualQuality)}`
    } else {
      qualityLabel = maxQuality ? getQualityLabel(maxQuality) : '未知'
    }

    sourceTestLog.info(`[${source.name}] ========== 最高音质匹配诊断 ==========`)
    sourceTestLog.info(`[${source.name}] 各档位测试结果:`)
    for (const q of qualityLevels) {
      const r = qualityResults[q]
      if (!r) {
        sourceTestLog.info(`[${source.name}]   ${q}: 未测试`)
      } else if (r.success) {
        sourceTestLog.info(`[${source.name}]   ${q}: ✓ 通过 (格式=${r.actualFormat || '未知'})`)
      } else {
        sourceTestLog.info(`[${source.name}]   ${q}: ✗ ${r.error}`)
      }
    }
    sourceTestLog.info(`[${source.name}] detectedQualities: ${JSON.stringify(detectedQualities)}`)
    sourceTestLog.info(`[${source.name}] maxQuality原始值: ${maxQuality}`)
    sourceTestLog.info(`[${source.name}] qualityLabel: ${qualityLabel}`)
    sourceTestLog.info(`[${source.name}] ==========================================`)

    if (downgradeIssues.length > 0) {
      downgradeIssues.forEach(issue => {
        sourceTestLog.info(`[${source.name}] [WARN] ${issue}`)
      })
    }
    if (typeDowngradeWarnings.length > 0) {
      typeDowngradeWarnings.forEach(warning => {
        sourceTestLog.info(`[${source.name}] [WARN] 类型降级: ${warning}`)
      })
    }
    if (encryptedWarnings.length > 0) {
      const highestWarning = encryptedWarnings.find(w => w.includes('检测到最高音质'))
      if (highestWarning) {
        sourceTestLog.info(`[${source.name}] [WARN] ${highestWarning}`)
      }
      encryptedWarnings.filter(w => !w.includes('检测到最高音质')).forEach(warning => {
        sourceTestLog.info(`[${source.name}] [WARN] ${warning}`)
      })
    }
    if (permissionWarnings.length > 0) {
      sourceTestLog.info(`[${source.name}] [WARN] 权限警告`)
      permissionWarnings.forEach(warning => {
        sourceTestLog.info(`[${source.name}] [WARN] ${warning}`)
      })
    }

    if (!maxQuality) {
      const allErrors = Object.values(qualityResults).map(r => r.error || '')
      const errorMessage = summarizeFailure(allErrors, permissionWarnings)

      sourceTestLog.info(`[${source.name}] ========== 测试完成: ${errorMessage} ==========`)

      if (testMode === 'full') {
        const { fullResults: fr, fullStats: fs } = buildFullResults(qualityResults)
        sourceTestLog.info(`[${source.name}] ========== 全量测试完成: 通过:${fs.pass} 警告:${fs.warn} 错误:${fs.error} ==========`)
        return {
          delay: totalDelay,
          maxQuality: null,
          message: fs.error === qualityLevels.length
            ? errorMessage
            : `实际最高音质: ${qualityLabel}`,
          success: fs.error === 0,
          searchedSong: songDisplay,
          fullResults: fr,
          fullStats: fs,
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

    sourceTestLog.info(`[${source.name}] ========== 测试完成: 实际最高音质 ${qualityLabel} (${maxQuality || '无'}) ==========`)

    if (testMode === 'full') {
      const { fullResults: fr, fullStats: fs } = buildFullResults(qualityResults)
      sourceTestLog.info(`[${source.name}] ========== 全量测试完成: 通过:${fs.pass} 警告:${fs.warn} 错误:${fs.error} ==========`)
      return {
        delay: totalDelay,
        maxQuality,
        message: `实际最高音质: ${qualityLabel}`,
        success: fs.error === 0,
        searchedSong: songDisplay,
        fullResults: fr,
        fullStats: fs,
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
  } catch (error: any) {
    const totalDelay = Date.now() - totalStartTime
    sourceTestLog.info(`[${source.name}] ========== 测试失败: ${error.message} ==========`)

    return {
      delay: totalDelay,
      maxQuality: null,
      message: error?.message || '不支持该平台',
      success: false,
      searchedSong: songDisplay,
    }
  }
}
