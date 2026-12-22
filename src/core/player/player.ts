import { isExternalPlaybackControl } from '@/core/init/playback'
import { setProgress as setRestoredProgress } from './progress'
import {
  isInitialized,
  initial as playerInitial,
  isEmpty,
  setPause,
  setPlay,
  setResource,
  setStop,
  setVolume,
  initTrackInfo,
} from '@/plugins/player'
import { setStatusText } from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import settingState from '@/store/setting/state'
import { getList, setPlayMusicInfo, setMusicInfo, setPlayListId } from '@/core/player/playInfo'
import { addListMusics, removeListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'
import { addDislikeInfo } from '@/core/dislikeList'
import { clearPlayedList, addPlayedList, removePlayedList } from '@/core/player/playedList'
import { clearTempPlayeList, removeTempPlayList } from '@/core/player/tempPlayList'
import { getMusicUrl, getPicPath, getLyricInfo } from '@/core/music'
import {
  getOtherSource,
  getPlayQuality,
  getPreferredQuality,
  QUALITY_RANK,
  resetQualitySelectionDedup,
  hasVisibleTimedLyric,
  hasUsableLyricText,
  NO_LYRIC_ERROR_MESSAGE,
  PURE_MUSIC_LYRIC,
  normalizeLyricText,
  normalizeLyricTimeTags,
  buildUntimedLyric,
  getLyricPlainLines,
  isWyCloudMusic,
} from '@/core/music/utils'
import { getLogFilter } from '@/utils/debugLog'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { executeFailureStrategy, type FailureStrategyResult } from './playerErrorHandler'

import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { startPreload } from './preload'
import { getOfflineCachedUrl, recordOfflineUrl } from './offlineUrlMap'
import { isCached } from '@/plugins/player/utils'
import { preloadLog } from '@/utils/log'

import BackgroundTimer from 'react-native-background-timer'
import { checkIgnoringBatteryOptimization, checkNotificationPermission } from '@/utils/tools'
type RelayTarget = LX.OnlineSource | 'none'

let playIntent = false
const setPlayIntent = (val: boolean) => {
  playIntent = val
}
export const getPlayIntent = () => playIntent

let trackChangeStartedAt = 0
let lastResolvedUrl = ''
let lastResolvedMusicId = ''
export const getTrackChangeStartedAt = () => trackChangeStartedAt
export const getResolvedMusicUrl = () => ({ id: lastResolvedMusicId, url: lastResolvedUrl })
export const clearTrackChangeStart = () => {
  trackChangeStartedAt = 0
}

const RELAY_SOURCE_LABELS: Record<LX.OnlineSource, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
}

const isRelayTarget = (target: unknown): target is LX.OnlineSource =>
  typeof target === 'string' && target !== 'none' && target in RELAY_SOURCE_LABELS

const resolveRelayMusic = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh: boolean
): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  requestedQuality: LX.Quality
  actualQuality?: string
  qualityConfidence?: 'confirmed' | 'suspected'
} | null> => {
  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const source = currentMusicInfo.source
  const configuredTarget = settingState.setting['player.relayBySource'][source] as
    | RelayTarget
    | undefined
  const preferredTarget = configuredTarget
  const relayLog = (...messages: unknown[]) => console.log('RELAY_DIAG', timePrefix(), ...messages)

  const relayDecision = {
    enabled: settingState.setting['player.relayEnabled'],
    source,
    preferredTarget,
    configuredTarget,
    songId: currentMusicInfo.id,
    songName: currentMusicInfo.name,
    isRefresh,
  }
  if (!settingState.setting['player.relayEnabled']) {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(总开关关闭)' })
    return null
  }
  if (source === 'local') {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(本地歌曲)' })
    return null
  }
  /*
    Relay playback ("play NetEase tracks from the configured platform") must never
    apply to cloud-drive tracks: their only valid source is the user's own cloud file.
  */
  if (isWyCloudMusic(currentMusicInfo as LX.Music.MusicInfo)) {
    relayLog('RELAY_SKIP', { ...relayDecision, reason: 'wy_cloud_track' })
    return null
  }
  if (!isRelayTarget(preferredTarget) || preferredTarget === source) {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(首选目标无效)' })
    return null
  }
  relayLog('转播决策', { ...relayDecision, 结果: '进入跨平台搜索' })

  try {
    const relayMusicInfo = musicInfo

    const matchedSources = await getOtherSource(relayMusicInfo, isRefresh)
    relayLog('跨平台搜索完成', {
      source,
      preferredTarget,
      count: matchedSources.length,
      sources: matchedSources.map((item) => item.source),
    })

    const preferredCandidate = matchedSources.find((item) => item.source === preferredTarget)
    const fallbackCandidates = matchedSources.filter((item) => item.source !== preferredTarget)
    const candidates = preferredCandidate
      ? [preferredCandidate, ...fallbackCandidates]
      : fallbackCandidates
    const phase = preferredCandidate ? 'preferred' : 'fallback'

    if (!candidates.length) {
      relayLog('没有任何匹配平台，回退原始播放', { source, preferredTarget })
      return null
    }

    relayLog('准备尝试平台', {
      source,
      preferredTarget,
      phase,
      candidates: candidates.map((item) => item.source),
    })

    for (const matchedMusicInfo of candidates) {
      const target = matchedMusicInfo.source
      const preferredQuality = getPreferredQuality(target)
      const requestedQuality = getPlayQuality(preferredQuality, matchedMusicInfo)
      const qualitySizes = matchedMusicInfo.meta?._qualitys ?? {}
      relayLog('尝试平台', {
        source,
        target,
        preferredTarget,
        phase: target === preferredTarget ? 'preferred' : 'fallback',
        targetSongId: matchedMusicInfo.id,
        targetSongName: matchedMusicInfo.name,
        requestedQuality,
      })

      try {
        const url = await getMusicUrl({
          musicInfo: matchedMusicInfo,
          isRefresh,
          quality: requestedQuality,
          allowToggleSource: false,
        })
        if (!url) throw new Error('目标平台返回空地址')

        let actualQuality: string | undefined = requestedQuality
        let qualityConfidence: 'confirmed' | 'suspected' | undefined
        if (/^https?:\/\//i.test(url)) {
          const validation = await validateAudioUrl(
            url,
            requestedQuality,
            qualitySizes,
            undefined,
            {
              source: target,
            }
          )
          actualQuality = validation.actualQuality ?? requestedQuality
          qualityConfidence = validation.qualityConfidence
          if (!validation.valid) throw new Error('目标URL校验失败')
        }

        relayLog('转播成功', {
          source,
          target,
          preferredTarget,
          phase: target === preferredTarget ? 'preferred' : 'fallback',
          songId: currentMusicInfo.id,
          songName: currentMusicInfo.name,
          targetSongId: matchedMusicInfo.id,
          targetSongName: matchedMusicInfo.name,
          requestedQuality,
          actualQuality,
          urlScheme: url.split(':', 1)[0],
        })
        return {
          url,
          musicInfo: { ...matchedMusicInfo, id: currentMusicInfo.id },
          requestedQuality,
          actualQuality,
          qualityConfidence,
        }
      } catch (error: unknown) {
        relayLog('平台尝试失败，继续下一个候选', {
          source,
          target,
          preferredTarget,
          phase: target === preferredTarget ? 'preferred' : 'fallback',
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    relayLog('转播失败，回退原始播放', {
      source,
      preferredTarget,
      candidates: candidates.map((item) => item.source),
    })
    return null
  } catch (error: unknown) {
    relayLog('转播异常，回退原始播放', {
      source,
      preferredTarget,
      songId: currentMusicInfo.id,
      songName: currentMusicInfo.name,
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}

const createGettingUrlId = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem) => {
  const tInfo =
    'progress' in musicInfo
      ? musicInfo.metadata.musicInfo.meta.toggleMusicInfo
      : musicInfo.meta.toggleMusicInfo
  return `${musicInfo.id}_${tInfo?.id ?? ''}`
}

const diffCurrentMusicInfo = (curMusicInfo: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  return (
    createGettingUrlId(curMusicInfo) != global.lx.gettingUrlId ||
    curMusicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
    playerState.isPlay
  )
}

const createDelayNextTimeout = (delay: number) => {
  let timeout: number | null
  const clearDelayNextTimeout = () => {
    if (timeout) {
      BackgroundTimer.clearTimeout(timeout)
      timeout = null
    }
  }

  const addDelayNextTimeout = () => {
    clearDelayNextTimeout()
    timeout = BackgroundTimer.setTimeout(() => {
      timeout = null
      if (global.lx.isPlayedStop) return
      void playNext(true)
    }, delay)
  }

  return {
    clearDelayNextTimeout,
    addDelayNextTimeout,
  }
}
const { addDelayNextTimeout, clearDelayNextTimeout } = createDelayNextTimeout(5000)
const { addDelayNextTimeout: addLoadTimeout, clearDelayNextTimeout: clearLoadTimeout } =
  createDelayNextTimeout(30000)

type MusicPlayUrlResult = FailureStrategyResult

const SAME_SOURCE_RETRY_MAX = 2
const SAME_SOURCE_RETRY_TIMEOUT_DEFAULT_SEC = 8
const getSameSourceRetryTimeoutMs = (): number => {
  const sec = parseInt(String(settingState.setting['player.mainProcessTimeout'] ?? ''), 10)
  return Number.isFinite(sec) && sec > 0 ? sec * 1000 : SAME_SOURCE_RETRY_TIMEOUT_DEFAULT_SEC * 1000
}

const withFallbackTimeout = <T>(task: Promise<T>, ms: number): Promise<T | null> =>
  new Promise<T | null>((resolve) => {
    let settled = false
    const timer = BackgroundTimer.setTimeout(() => {
      if (settled) return
      settled = true
      resolve(null)
    }, ms)
    void task
      .then((value) => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        resolve(value)
      })
      .catch(() => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        resolve(null)
      })
  })

export const retrySameSourceUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  quality: LX.Quality,
  expectSongId?: string
): Promise<string | null> => {
  if (!settingState.setting['player.enableFailureStrategy']) return null

  const timeoutMs = getSameSourceRetryTimeoutMs()

  for (let i = 0; i < SAME_SOURCE_RETRY_MAX; i++) {
    if (global.lx.isPlayedStop) return null
    if (expectSongId && playerState.playMusicInfo.musicInfo?.id !== expectSongId) return null
    const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
    console.log(
      `[PLAYER][same_source_retry] attempt=${i + 1}/${SAME_SOURCE_RETRY_MAX} | source=${currentMusicInfo.source} | quality=${quality} | fallback_timeout=${timeoutMs / 1000}s`
    )
    setStatusText('音频加载失败，同源重取中')
    const url = await withFallbackTimeout(
      getMusicUrl({
        musicInfo,
        quality,
        isRefresh: true,
        allowToggleSource: false,
        silent: true,
      }),
      timeoutMs
    )
    if (url) {
      return url
    }
    console.log(`SAME_SOURCE_RETRY event=retry_failed attempt=${i + 1} reason=empty_url`)
  }
  return null
}

let cancelDelayRetry: (() => void) | null = null
const delayRetry = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false
): Promise<MusicPlayUrlResult | null> => {
  return new Promise<MusicPlayUrlResult | null>((resolve, reject) => {
    const time = 3
    setStatusText(global.i18n.t('player__getting_url_delay_retry', { time }))
    const tiemout = setTimeout(() => {
      getMusicPlayUrl(musicInfo, isRefresh, true)
        .then((result) => {
          cancelDelayRetry = null
          setStatusText('')
          resolve(result)
        })
        .catch(async (err: unknown) => {
          cancelDelayRetry = null
          reject(err)
        })
    }, time * 1000)
    cancelDelayRetry = () => {
      clearTimeout(tiemout)
      cancelDelayRetry = null
      resolve(null)
    }
  })
}

const getMusicPlayUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false,
  isRetryed = false,
  allowToggleSource?: boolean,
  allowDeadUrlRetry = true
): Promise<MusicPlayUrlResult | null> => {
  setStatusText(global.i18n.t('player__getting_url'))
  addLoadTimeout()

  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const selectedQuality = playerState.playQuality
  const isWebDAVMusic =
    'webdav' in currentMusicInfo.meta && (currentMusicInfo.meta as any).webdav === true
  const isCloudDriveMusic = isWebDAVMusic || isOneDriveMusicInfo(currentMusicInfo)
  const isLocalMusic = currentMusicInfo.source === 'local'
  const isWyCloud = isWyCloudMusic(currentMusicInfo as LX.Music.MusicInfo)
  const toggleMusicInfo = currentMusicInfo.meta.toggleMusicInfo

  let url: string | null = null
  let resolvedMusicInfo: LX.Music.MusicInfo | LX.Download.ListItem = musicInfo

  console.log(
    `[PLAYER][url] start id=${currentMusicInfo.id} source=${currentMusicInfo.source} local=${isLocalMusic} cloud=${isCloudDriveMusic} wyCloud=${isWyCloud} quality=${selectedQuality} qualitys=${Object.keys((currentMusicInfo as LX.Music.MusicInfoOnline).meta?._qualitys ?? {}).length} refresh=${isRefresh} retry=${isRetryed} toggleInfo=${toggleMusicInfo ? 'yes' : 'no'} allowToggle=${allowToggleSource !== false}`
  )

  /*
    A cloud-drive track only exists on the user's cloud; a stored "source switch"
    (from an earlier failed attempt) must not hijack it with another platform.
  */
  if (!isLocalMusic && toggleMusicInfo && !isWyCloud) {
    try {
      url = await getMusicUrl({
        musicInfo: toggleMusicInfo,
        quality: selectedQuality,
        isRefresh,
        allowToggleSource: false,
      })
      if (url) resolvedMusicInfo = toggleMusicInfo
    } catch {}
    console.log(`[PLAYER][url] step=persisted_switch result=${url ? 'hit' : 'miss'}`)
  }

  if (!url) {
    try {
      url = await getMusicUrl({
        musicInfo,
        quality: selectedQuality,
        isRefresh,
        allowToggleSource: false,
        onToggleSource(mInfo?: LX.Music.MusicInfoOnline) {
          if (diffCurrentMusicInfo(musicInfo)) return
          setStatusText(global.i18n.t('toggle_source_try'))
        },
      })
    } catch (err) {
      console.log(
        `[PLAYER][url] step=primary error=${err instanceof Error ? err.message : String(err)}`
      )
    }
    console.log(`[PLAYER][url] step=primary result=${url ? 'hit' : 'miss'} url=${url ?? 'none'}`)
  }

  if (!url && isLocalMusic && toggleMusicInfo) {
    try {
      url = await getMusicUrl({
        musicInfo: toggleMusicInfo,
        quality: selectedQuality,
        isRefresh,
        allowToggleSource: false,
      })
      if (url) resolvedMusicInfo = toggleMusicInfo
    } catch {}
    console.log(`[PLAYER][url] step=local_switch result=${url ? 'hit' : 'miss'}`)
  }

  if (!url) {
    url = await retrySameSourceUrl(musicInfo, selectedQuality, currentMusicInfo.id)
    console.log(`[PLAYER][url] step=same_source_retry result=${url ? 'hit' : 'miss'}`)
  }

  if (!url) {
    const enableCacheValidation = settingState.setting['player.enableCacheValidation']
    if (!enableCacheValidation) {
      console.log('OFFLINE_CACHE event=skipped reason=cache_disabled action=failure_strategy')
    }
    const offlineReqQuality =
      !isLocalMusic && !('progress' in currentMusicInfo)
        ? getPlayQuality(selectedQuality, currentMusicInfo as LX.Music.MusicInfoOnline)
        : selectedQuality
    const offlineCached = enableCacheValidation
      ? await getOfflineCachedUrl(musicInfo, offlineReqQuality)
      : null
    if (offlineCached) {
      const offlineMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
      console.log('CACHE_TRACE#4 OFFLINE_CACHE event=hit action=play_local_simple_cache', {
        songId: offlineMusicInfo.id,
        source: offlineMusicInfo.source,
        quality: offlineCached.quality,
        url: offlineCached.url,
      })
      setStatusText('离线播放（已缓存音频）')
      return {
        url: offlineCached.url,
        index: -1,
        musicInfo,
        actualSource: null,
        requestedQuality: selectedQuality,
        actualQuality: offlineCached.quality,
        qualityConfidence: offlineCached.quality ? 'confirmed' : undefined,
      } as MusicPlayUrlResult
    }
    console.log(
      `[PLAYER][url] miss action=failure_strategy id=${currentMusicInfo.id} source=${currentMusicInfo.source} local=${isLocalMusic} quality=${selectedQuality}`
    )
    return executeFailureStrategy(
      musicInfo,
      isRefresh,
      new Error('URL为空'),
      undefined,
      0,
      allowToggleSource
    )
  }

  const result: MusicPlayUrlResult = {
    url,
    index: -1,
    musicInfo: resolvedMusicInfo,
    actualSource: null,
  }

  const requestedQuality = getPlayQuality(
    selectedQuality,
    resolvedMusicInfo as LX.Music.MusicInfoOnline
  )

  if (isCloudDriveMusic || !/^https?:\/\//i.test(url)) {
    if (!isCloudDriveMusic) {
      console.log(`LOCAL_PLAYBACK event=direct_local_file action=skip_url_validation`)
    }
    // 本地/云盘/解密后的 file:// 音频不走 HTTP 验证。这里必须把实际音质一并返回，
    // 否则 setMusicUrl 只能用 playerState.playQuality（切音质/失败策略可能已改过它），
    // 导致播放页音质标签与实际播放的档位不一致（用户反馈“降级播放但标签没同步回调”）。
    // 汽水 CENC 解密产物、下载缓存都是按 requestedQuality 取流/解密的，实际音质即请求音质。
    return {
      ...result,
      requestedQuality,
      actualQuality: requestedQuality,
      qualityConfidence: 'suspected',
    } as MusicPlayUrlResult
  }

  const qualitySizes = (resolvedMusicInfo as LX.Music.MusicInfoOnline).meta?._qualitys || {}
  // Cloud-drive files carry arbitrary names (`*.data`), the extension says nothing about the audio format.
  if (isWyCloud) console.log('WY_CLOUD event=validate skip_format_check=true reason=cloud_file')
  const validation = await validateAudioUrl(
    url,
    requestedQuality,
    qualitySizes,
    (msg) => console.log(`URL_VALIDATE ${msg}`),
    {
      source: (resolvedMusicInfo as LX.Music.MusicInfoOnline).source,
      skipFormatCheck: isWyCloud,
    }
  )
  const { valid: isValid, actualQuality, qualityConfidence } = validation
  if (isValid && actualQuality && QUALITY_RANK.includes(actualQuality as LX.Quality)) {
    if (playerState.playQuality !== actualQuality) {
      playerAction.setPlayQuality(actualQuality as LX.Quality)
    }
  }

  if (!isValid) {
    const isNetworkError = !!validation.error && validation.httpStatus == null
    if (isNetworkError) {
      console.log(
        `QUALITY_VALIDATE event=validation_error reason=offline_suspected action=fallback_local_cache error=${validation.error}`
      )
      const enableCacheValidation = settingState.setting['player.enableCacheValidation']
      if (!enableCacheValidation) {
        console.log('OFFLINE_CACHE event=skipped reason=cache_disabled action=proceed_local_check')
      }
      const offlineCached = enableCacheValidation
        ? await getOfflineCachedUrl(musicInfo, requestedQuality)
        : null
      if (offlineCached) {
        setStatusText('离线播放（已缓存音频）')
        return {
          url: offlineCached.url,
          index: -1,
          musicInfo,
          actualSource: null,
          requestedQuality: selectedQuality,
          actualQuality: offlineCached.quality,
          qualityConfidence: offlineCached.quality ? 'confirmed' : undefined,
        } as MusicPlayUrlResult
      }
      const localCached = await isCached(url).catch(() => false)
      if (localCached) {
        console.log(
          `QUALITY_VALIDATE event=local_cache_hit action=offline_delivery quality_fallback=requested url=${url}`
        )
        return {
          ...result,
          requestedQuality,
          actualQuality: selectedQuality,
          qualityConfidence: 'guessed',
        } as MusicPlayUrlResult
      }
      setStatusText('URL验证失败，尝试降级...')
      return executeFailureStrategy(
        musicInfo,
        isRefresh,
        new Error('URL验证失败且本地无缓存'),
        undefined,
        0,
        allowToggleSource
      )
    }
    const isDeadUrl = (validation.httpStatus ?? 0) >= 400 || !!validation.error
    if (allowDeadUrlRetry && isDeadUrl) {
      console.log(
        `[PLAYER][quality_verify] url_dead (httpStatus: ${validation.httpStatus ?? 'none'}${
          validation.error ? `, error: ${validation.error}` : ''
        }) action=invalidate_and_refetch (main_route + same_source_retry)`
      )
      setStatusText('链接已失效，重新获取')
      return await getMusicPlayUrl(musicInfo, true, isRetryed, allowToggleSource, false)
    }
    setStatusText('URL验证失败，尝试降级...')
    return executeFailureStrategy(
      musicInfo,
      isRefresh,
      new Error('URL验证失败'),
      undefined,
      0,
      allowToggleSource
    )
  }
  return {
    ...result,
    requestedQuality,
    actualQuality: actualQuality as string | undefined,
    qualityConfidence,
  } as MusicPlayUrlResult
}
const bootT0 = Date.now()
const timePrefix = () => `[+${Date.now() - bootT0}ms]`

export const setMusicUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh?: boolean,
  allowToggleSource?: boolean
) => {
  setPlayIntent(true)
  const originalMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  if (!isRefresh && !diffCurrentMusicInfo(musicInfo)) {
    return
  }
  if ((originalMusicInfo as LX.Music.MusicInfo).source === 'wy') {
    const cloudMeta = (originalMusicInfo as LX.Music.MusicInfo).meta as any
    console.log(
      `WY_CLOUD event=play_start song="${originalMusicInfo.name}" singer="${originalMusicInfo.singer}" id=${originalMusicInfo.id} cloudSongId=${cloudMeta?.cloudSongId ?? 'none'} metaSongId=${cloudMeta?.songId ?? 'none'} isCloud=${isWyCloudMusic(originalMusicInfo as LX.Music.MusicInfo)}`
    )
  }

  global.lx.playerResolvedMusicId = ''

  if (cancelDelayRetry) cancelDelayRetry()
  global.lx.gettingUrlId = createGettingUrlId(musicInfo)

  const getResolvedUrl = async () => {
    const relayResult = await resolveRelayMusic(musicInfo, !!isRefresh)
    if (relayResult) {
      return {
        ...relayResult,
        actualSource: relayResult.musicInfo.source,
      }
    }

    const playResult = await getMusicPlayUrl(musicInfo, isRefresh, false, allowToggleSource)
    const resolved = playResult as MusicPlayUrlResult | null
    if (!resolved) return null
    const finalActualQuality =
      resolved.actualQuality && QUALITY_RANK.includes(resolved.actualQuality as LX.Quality)
        ? resolved.actualQuality
        : (playerState.playQuality as LX.Quality)
    console.log(
      `QUALITY_DIAG#A event=final_ui_quality actual=${finalActualQuality} raw=${resolved.actualQuality} requested=${resolved.requestedQuality} preferred=${playerState.playQuality}`
    )
    return {
      ...resolved,
      actualQuality: finalActualQuality,
      qualityConfidence: resolved.qualityConfidence,
    }
  }

  void getResolvedUrl()
    .then((result) => {
      if (!result) {
        return
      }
      const currentMusicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo.id !== currentMusicInfo?.id) {
        setStatusText('')
        return
      }

      const effectiveQuality: LX.Quality =
        result.actualQuality && QUALITY_RANK.includes(result.actualQuality as LX.Quality)
          ? (result.actualQuality as LX.Quality)
          : (result.requestedQuality ?? (playerState.playQuality as LX.Quality))
      console.log(
        `QUALITY_DIAG#B event=record_quality effective=${effectiveQuality} raw=${result.actualQuality} requested=${result.requestedQuality} preferred=${playerState.playQuality}`
      )
      if (playerState.playQuality !== effectiveQuality) {
        playerAction.setPlayQuality(effectiveQuality)
      }
      playerAction.setActualSource(result.actualSource)
      global.lx.playerResolvedMusicId = result.musicInfo.id
      lastResolvedUrl = result.url
      lastResolvedMusicId = result.musicInfo.id

      global.lx.gettingUrlId = ''
      clearLoadTimeout()
      setStatusText('')
      if (isWyCloudMusic(originalMusicInfo as LX.Music.MusicInfo)) {
        console.log(
          `WY_CLOUD event=play_submit song="${originalMusicInfo.name}" id=${originalMusicInfo.id} url=${result.url}`
        )
      }
      if (__DEV__ && trackChangeStartedAt) {
        console.log(
          `PLAYER_TRACE event=url_ready gap_ms=${Date.now() - trackChangeStartedAt} song_id=${musicInfo.id} source=${originalMusicInfo.source}`
        )
      }
      setResource(
        result.musicInfo,
        result.url,
        playerState.progress.nowPlayTime,
        () => getPlayIntent() && playerState.playMusicInfo.musicInfo?.id === musicInfo.id
      )
      if (settingState.setting['player.enableCacheValidation']) {
        recordOfflineUrl(musicInfo, result.url, effectiveQuality)
      } else {
        console.log(
          `OFFLINE_CACHE event=record_skipped reason=cache_disabled song_id=${musicInfo.id} source=${originalMusicInfo.source}`
        )
      }
      console.log(
        `CACHE_TRACE#2 event=submit_play_url song_id=${musicInfo.id} source=${originalMusicInfo.source} quality=${effectiveQuality} url=${result.url}`
      )
      setTimeout(() => {
        void isCached(result.url).then((ok: boolean) => {
          console.log(
            `CACHE_TRACE#3 event=cache_lookup_after_playback song_id=${musicInfo.id} is_cached=${ok}`
          )
        })
      }, 15_000)

      preloadLog.info(`Current song URL ready, triggering preload`)
      startPreload()
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (isWyCloudMusic(originalMusicInfo as LX.Music.MusicInfo)) {
        console.log(
          `WY_CLOUD event=play_failed song="${originalMusicInfo.name}" id=${originalMusicInfo.id} reason=${message}`
        )
      }
      setStatusText(message)
      global.app_event.error()
    })
    .finally(() => {
      if (musicInfo.id === playerState.playMusicInfo.musicInfo?.id && global.lx.gettingUrlId) {
        global.lx.gettingUrlId = ''
        clearLoadTimeout()
      }
    })
}

const getMusicDurationMs = (musicInfo: LX.Player.PlayMusic): number => {
  const info = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const interval = (info as { interval?: string | null }).interval
  if (!interval) return 0
  const matched = /^(\d{1,3}):(\d{1,2})/.exec(interval)
  if (matched) return (Number(matched[1]) * 60 + Number(matched[2])) * 1000
  const seconds = Number(interval)
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0
}

const buildLyricFailedState = (isNoLyric: boolean) => ({
  lrc: `[00:00.000]${global.i18n.t(isNoLyric ? 'lyric__no_lyric' : 'lyric__load_error')}`,
  tlrc: '',
  lxlrc: '',
  rlrc: '',
  rawlrc: '',
})

const isNoLyricError = (err: unknown): boolean =>
  err instanceof Error && err.message === NO_LYRIC_ERROR_MESSAGE

// 与 src/plugins/lyricWord.ts 的逐字歌词强制标记保持一致
const FORCE_WORD_LYRIC_TAG = '[lx:force-word]'

const buildLyricState = (musicInfo: LX.Player.PlayMusic, lyricInfo: LX.Player.LyricInfo) => {
  let lrc = normalizeLyricText(lyricInfo.lyric, lyricInfo.tlyric)
  let placeholderApplied = lrc === PURE_MUSIC_LYRIC
  let untimedConverted = false
  if (!hasVisibleTimedLyric(lrc) && hasUsableLyricText(lrc)) {
    lrc = buildUntimedLyric(lrc, getMusicDurationMs(musicInfo))
    placeholderApplied = false
    untimedConverted = true
  }
  if (getLogFilter('lyric')) {
    const info = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
    console.log(
      `[LYRIC][apply] | source=${info.source} id=${info.id} | ${info.name} - ${info.singer} | placeholder=${placeholderApplied} untimed_converted=${untimedConverted} visible_timed_lines=${hasVisibleTimedLyric(lrc)}`
    )
    if (placeholderApplied) {
      console.log(`[LYRIC][apply] no_visible_content action=use_placeholder: ${lrc}`)
    } else if (untimedConverted) {
      console.log(
        `[LYRIC][apply] untimed_lyric action=spread_by_duration lines=${getLyricPlainLines(lrc).length}`
      )
    }
  }
  const normalizedLxlrc = placeholderApplied ? '' : normalizeLyricTimeTags(lyricInfo.lxlyric)
  // 酷狗/酷我/QQ 等内置音源会返回真实的逐字歌词(lxlyric)，但逐字歌词开关默认关闭，
  // 判定条件 shouldShowWordLyric = isWordLyricEnabled || isCurrentWordLyricForced()，
  // 导致有逐字数据时仍按逐行显示。既然音源已提供逐字数据，就注入 force 标记强制逐字，
  // 让「逐字歌词」恢复为逐字显示（开关只影响没有逐字数据、需要客户端自己造逐字的场景）。
  const forcedLxlrc =
    normalizedLxlrc && !normalizedLxlrc.startsWith(FORCE_WORD_LYRIC_TAG)
      ? `${FORCE_WORD_LYRIC_TAG}\n${normalizedLxlrc}`
      : normalizedLxlrc
  return {
    lrc,
    tlrc: placeholderApplied ? '' : normalizeLyricTimeTags(lyricInfo.tlyric),
    lxlrc: forcedLxlrc,
    rlrc: placeholderApplied ? '' : normalizeLyricTimeTags(lyricInfo.rlyric),
    rawlrc: lyricInfo.rawlrcInfo.lyric,
  }
}

const handleRestorePlay = async (
  restorePlayInfo: LX.Player.SavedPlayInfo,
  isCurrent: () => boolean
) => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return

  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const preferredQuality = getPreferredQuality(currentMusicInfo.source as LX.OnlineSource)
  if (playerState.playQuality !== preferredQuality) {
    console.log(
      `STARTUP_RESTORE event=init_quality from=${playerState.playQuality} to=${preferredQuality}`
    )
    playerAction.setPlayQuality(preferredQuality)
  }

  setRestoredProgress(restorePlayInfo.time, restorePlayInfo.maxTime)

  const playMusicInfo = playerState.playMusicInfo

  await initTrackInfo(musicInfo, playerState.musicInfo, isCurrent)
  if (!isCurrent()) return

  void getPicPath({ musicInfo, listId: playMusicInfo.listId }).then((url: string) => {
    if (
      !isCurrent() ||
      musicInfo.id != playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    )
      return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  })

  void getLyricInfo({ musicInfo })
    .then((lyricInfo) => {
      if (!isCurrent() || musicInfo.id != playMusicInfo.musicInfo?.id) return
      setMusicInfo(buildLyricState(musicInfo, lyricInfo))
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      if (getLogFilter('lyric'))
        console.log('[LYRIC][fetch] failed', err instanceof Error ? err.message : err)
      console.log(err instanceof Error ? err.message : err)
      if (!isCurrent() || musicInfo.id != playMusicInfo.musicInfo?.id) return
      const isNoLyric = isNoLyricError(err)
      setMusicInfo(buildLyricFailedState(isNoLyric))
      global.app_event.lyricUpdated()
      setStatusText(global.i18n.t(isNoLyric ? 'lyric__no_lyric' : 'lyric__load_error'))
    })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}

const applyLyric = (musicInfo: LX.Player.PlayMusic) => {
  void getLyricInfo({ musicInfo })
    .then((lyricInfo) => {
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setMusicInfo(buildLyricState(musicInfo, lyricInfo))
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      if (getLogFilter('lyric'))
        console.log('[LYRIC][fetch] failed', err instanceof Error ? err.message : err)
      console.log(err instanceof Error ? err.message : err)
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      const isNoLyric = isNoLyricError(err)
      setMusicInfo(buildLyricFailedState(isNoLyric))
      global.app_event.lyricUpdated()
      setStatusText(global.i18n.t(isNoLyric ? 'lyric__no_lyric' : 'lyric__load_error'))
    })
}

const debouncePlay = (musicInfo: LX.Player.PlayMusic) => {
  setMusicUrl(musicInfo)

  void getPicPath({ musicInfo, listId: playerState.playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    )
      return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  })

  applyLyric(musicInfo)
}

export const handlePlay = async (canStart = () => true) => {
  if (!canStart()) return
  const selected = playerState.playMusicInfo.musicInfo
  const restoreInfo = global.lx.restorePlayInfo
  global.lx.restorePlayInfo = null
  const replayUrl = !restoreInfo && selected?.id === lastResolvedMusicId ? lastResolvedUrl : ''
  // Set intent before any await so a later pause can still cancel this replay.
  if (replayUrl) setPlayIntent(true)

  if (!isInitialized()) {
    if (!isExternalPlaybackControl()) {
      await checkNotificationPermission()
      void checkIgnoringBatteryOptimization()
    }
    if (!canStart()) return
    await playerInitial({
      volume: settingState.setting['player.volume'],
      playRate: settingState.setting['player.playbackRate'],
      cacheSize: settingState.setting['player.cacheSize']
        ? parseInt(settingState.setting['player.cacheSize'])
        : 0,
      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
    })
  }

  const { isCastActive } = await import('@/core/xiaomusic/xiaoaiCast')
  if (!canStart()) return
  if (isCastActive()) await setVolume(0)
  if (!canStart() || playerState.playMusicInfo.musicInfo !== selected) return

  global.lx.playerError = false
  global.lx.isPlayedStop &&= false
  resetRandomNextMusicInfo()

  if (restoreInfo) {
    await handleRestorePlay(restoreInfo, canStart)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo

  if (!musicInfo) return
  const globalDefaultQuality = getPreferredQuality(musicInfo.source)
  if (playerState.playQuality !== globalDefaultQuality) {
    console.log(
      `TRACK_CHANGE event=reset_quality from=${playerState.playQuality} to=${globalDefaultQuality}`
    )
    resetQualitySelectionDedup()
    playerAction.setPlayQuality(globalDefaultQuality)
  }

  clearDelayNextTimeout()
  clearLoadTimeout()

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)

  /*
    Same-track replay (single loop, or tapping the song that already finished) must not
    re-enter the URL chain: at that moment the native queue has already advanced to the
    silent placeholder track, so seekTo has no target and a refetch costs a full round
    trip. Reusing the resolved URL keeps offline looping working.
    Do not gate this branch on !isEmpty(): on a loop the queue has already moved to the
    placeholder track, so isEmpty() is true exactly here, and such a gate would skip
    only the case this branch exists to fix.
  */
  if (replayUrl) {
    trackChangeStartedAt = Date.now()
    setStatusText('')
    /*
      The track change above already emitted `musicToggled`, which clears the lyric engine,
      while this branch skips every lyric fetch. Re-apply the lyric here or a looping song
      stays lyric-less until the next track.
    */
    if (getLogFilter('lyric')) console.log('[LYRIC][apply] same_track_replay action=reapply')
    applyLyric(musicInfo)
    setResource(
      musicInfo,
      replayUrl,
      0,
      () => canStart() && getPlayIntent() && playerState.playMusicInfo.musicInfo === selected
    )
    return
  }

  await setStop()
  if (!canStart() || playerState.playMusicInfo.musicInfo !== selected) return

  global.app_event.pause()
  trackChangeStartedAt = Date.now()
  debouncePlay(musicInfo)
}

/**
 * Play song in list
 * @param listId list id
 * @param index song position to play
 */
export const playList = async (listId: string, index: number, canStart = () => true) => {
  if (!canStart()) return
  const prevListId = playerState.playInfo.playerListId
  const list = getList(listId)
  /*
    A key that is not in the list registry (virtual UI keys such as home cards) used
    to fail here with no sound and no message, which is indistinguishable from a dead
    tap. Keep the request as-is but make the cause visible in the log.
  */
  if (!list[index]) {
    console.warn(`[PLAYER][play_list] no_song listId=${listId} index=${index} total=${list.length}`)
  }
  setPlayListId(listId)
  setPlayMusicInfo(listId, list[index])
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId)
    clearPlayedList()
  clearTempPlayeList()
  clearNextPlayBatch()
  await handlePlay(canStart)
}

const handleToggleStop = async () => {
  await stop()
  setTimeout(() => {
    setPlayMusicInfo(null, null)
  })
}

const randomNextMusicInfo = {
  info: null as LX.Player.PlayMusicInfo | null,
  // index: -1,
}

/*
  Random mode ignores queue positions, so a song the user inserted right after the
  current one is never reached. This batch carries the songs that must play before
  shuffle resumes.
*/
let nextPlayBatch: LX.Player.PlayMusicInfo[] = []
export const appendNextPlayBatch = (list: LX.Player.PlayMusicInfo[]) => {
  nextPlayBatch.push(...list)
}
export const clearNextPlayBatch = () => {
  nextPlayBatch = []
}

export const resetRandomNextMusicInfo = () => {
  if (randomNextMusicInfo.info) {
    randomNextMusicInfo.info = null
    // randomNextMusicInfo.index = -1
  }
}

export const getNextPlayMusicInfo = async (): Promise<LX.Player.PlayMusicInfo | null> => {
  if (playerState.tempPlayList.length) {
    const playMusicInfo = playerState.tempPlayList[0]
    return playMusicInfo
  }

  if (nextPlayBatch.length) return nextPlayBatch[0]

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) return randomNextMusicInfo.info

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return null
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo!.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) + 1;
      index < playedList.length;
      index++
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) return playedList[index]
  }
  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return null
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  switch (togglePlayMethod) {
    case 'listLoop':
    case 'heartbeat':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      return null
  }
  if (nextIndex < 0) return null

  const nextPlayMusicInfo = {
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  }

  if (togglePlayMethod == 'random') {
    randomNextMusicInfo.info = nextPlayMusicInfo
    // randomNextMusicInfo.index = nextIndex
  }
  return nextPlayMusicInfo
}

const handlePlayNext = async (playMusicInfo: LX.Player.PlayMusicInfo, canStart: () => boolean) => {
  setPlayMusicInfo(playMusicInfo.listId, playMusicInfo.musicInfo, playMusicInfo.isTempPlay)
  await handlePlay(canStart)
}
/**
 * Play next song
 * @param isAutoToggle whether auto toggle
 * @returns
 */
export const playNext = async (isAutoToggle = false, canStart = () => true): Promise<void> => {
  const playSelection = (info: LX.Player.PlayMusicInfo) => {
    if (canStart()) return handlePlayNext(info, canStart)
  }
  if (playerState.tempPlayList.length) {
    const playMusicInfo = playerState.tempPlayList[0]
    removeTempPlayList(0)
    await playSelection(playMusicInfo)
    return
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (nextPlayBatch.length) {
    const playMusicInfo = nextPlayBatch.shift()!
    await playSelection(playMusicInfo)
    return
  }

  if (randomNextMusicInfo.info) {
    const randomInfo = randomNextMusicInfo.info
    randomNextMusicInfo.info = null
    await playSelection(randomInfo)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList

  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) + 1;
      index < playedList.length;
      index++
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) {
      await playSelection(playedList[index])
      return
    }
  }
  if (randomNextMusicInfo.info) {
    await playSelection(randomNextMusicInfo.info)
    return
  }
  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!canStart()) return
  if (!filteredList.length) {
    if (currentList.length > 0) {
      const nextIndex = (playInfo.playerPlayIndex + 1) % currentList.length
      await playSelection({
        musicInfo: currentList[nextIndex],
        listId: currentListId,
        isTempPlay: false,
      })
      return
    }
    return handleToggleStop()
  }
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  if (!isAutoToggle) {
    switch (togglePlayMethod) {
      case 'list':
      case 'none':
      case 'heartbeat':
        togglePlayMethod = 'listLoop' as any
    }
  }
  switch (togglePlayMethod) {
    case 'listLoop':
    case 'heartbeat':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      if (isAutoToggle) break
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    default:
      nextIndex = -1
      return
  }
  if (nextIndex < 0) return

  await playSelection({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * Play previous song
 */
export const playPrev = async (isAutoToggle = false, canStart = () => true): Promise<void> => {
  const playSelection = (info: LX.Player.PlayMusicInfo) => {
    if (canStart()) return handlePlayNext(info, canStart)
  }
  const playMusicInfo = playerState.playMusicInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()
  const playInfo = playerState.playInfo

  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) - 1;
      index > -1;
      index--
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index > -1) {
      await playSelection(playedList[index])
      return
    }
  }

  /*
    Random mode usually has nothing played before the current song, and the history walk
    above already returned when it did. Picking another random track here makes "previous"
    feel broken, so restart the current song instead.
  */
  if (!playMusicInfo.isTempPlay && settingState.setting['player.togglePlayMethod'] === 'random') {
    global.app_event.setProgress(0)
    return
  }

  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: false,
  })
  if (!canStart()) return
  if (!filteredList.length) return handleToggleStop()

  // let currentIndex = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex
  if (!playMusicInfo.isTempPlay) {
    let togglePlayMethod = settingState.setting['player.togglePlayMethod']
    switch (togglePlayMethod) {
      case 'list':
      case 'singleLoop':
      case 'none':
      case 'heartbeat':
        togglePlayMethod = 'listLoop' as any
    }
    switch (togglePlayMethod) {
      case 'random':
        nextIndex = getRandom(0, filteredList.length)
        break
      case 'listLoop':
      case 'list':
      case 'heartbeat':
        nextIndex = playerIndex === 0 ? filteredList.length - 1 : playerIndex - 1
        break
      case 'singleLoop':
        break
      default:
        nextIndex = -1
        return
    }
    if (nextIndex < 0) return
  }

  await playSelection({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * Resume playback
 */
export const play = () => {
  if (playerState.playMusicInfo.musicInfo == null) return

  setPlayIntent(true)

  const currentMusicInfo = playerState.playMusicInfo.musicInfo
  const currentId =
    'progress' in currentMusicInfo ? currentMusicInfo.metadata.musicInfo.id : currentMusicInfo.id

  const loadedTrackId = global.lx.playerTrackId || ''
  const loadedMusicId = loadedTrackId.split('__//')[0]
  const resolvedMusicId = global.lx.playerResolvedMusicId
  const songSource =
    'progress' in currentMusicInfo
      ? currentMusicInfo.metadata.musicInfo.source
      : currentMusicInfo.source
  const actualSource = playerState.playMusicInfo.actualSource
  /*
    After a failure-strategy switch (other platform or user plugin) the native track carries
    that source's own song id, so comparing ids alone reports a mismatch and refetches from
    the source that just failed. `actualSource` is the recorded result of that switch and is
    cleared on every track change, so it is safe to trust here as the authoritative signal.
  */
  const isSwitchedSource = !!actualSource && actualSource !== songSource
  const isTrackMismatch =
    !isSwitchedSource &&
    !isEmpty() &&
    loadedMusicId !== resolvedMusicId &&
    !loadedMusicId.startsWith(currentId)

  if (isEmpty() || isTrackMismatch) {
    if (createGettingUrlId(currentMusicInfo) != global.lx.gettingUrlId)
      setMusicUrl(currentMusicInfo)
    return
  }
  setStatusText('')
  void setPlay()
}

/**
 * Pause playback
 */
export const pause = async () => {
  setPlayIntent(false)
  await setPause()
}

/**
 * Stop playback
 */
export const stop = async () => {
  setPlayIntent(false)
  await setStop()
  setTimeout(() => {
    global.app_event.stop()
  })
}

/**
 * Toggle play/pause
 */
export const togglePlay = () => {
  global.lx.isPlayedStop &&= false
  if (playerState.isPlay) {
    void pause()
  } else {
    play()
  }
}

/**
 * Collect current playing song
 */
export const collectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void addListMusics(
    LIST_IDS.LOVE,
    [
      'progress' in playerState.playMusicInfo.musicInfo
        ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
        : playerState.playMusicInfo.musicInfo,
    ],
    settingState.setting['list.addMusicLocationType']
  )
}

/**
 * Uncollect current playing song
 */
export const uncollectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void removeListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo.id
      : playerState.playMusicInfo.musicInfo.id,
  ])
}

/**
 * Dislike current playing song
 */
export const dislikeMusic = async () => {
  if (!playerState.playMusicInfo.musicInfo) return
  const minfo =
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
      : playerState.playMusicInfo.musicInfo
  await addDislikeInfo([{ name: minfo.name, singer: minfo.singer }])
  await playNext(true)
}

/**
 * Headless playlist switch - state update only, no TrackPlayer calls
 * Used by WebViewSyncManager to switch tracks without triggering native audio chain
 */
export const playListHeadlessServer = (listId: string, index: number) => {
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList']) clearPlayedList()
  clearTempPlayeList()
}
