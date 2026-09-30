import {
  isInitialized,
  initial as playerInitial,
  isEmpty,
  setPause,
  setPlay,
  setResource,
  setStop,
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
  tryUserDefinedSourceToggle,
  resetQualitySelectionDedup,
} from '@/core/music/utils'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { executeFailureStrategy, type FailureStrategyResult } from './playerErrorHandler'
import { requestMsg } from '@/utils/message'
import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import { startPreload } from './preload'
import { getOfflineCachedUrl, recordOfflineUrl } from './offlineUrlMap'
import { isCached } from '@/plugins/player/utils'
import { preloadLog } from '@/utils/preloadLog'
import { webDAVLog } from '@/core/webdavMusic/logger'
import BackgroundTimer from 'react-native-background-timer'
import {
  checkIgnoringBatteryOptimization,
  checkNotificationPermission,
} from '@/utils/tools'
import { isQishuiEnabled } from '@/core/qishui'
import { getQsAudioDuration } from '@/utils/musicSdk/qs'
type RelayTarget = LX.OnlineSource | 'none'

/*
  ==================== 播放意图（playIntent） ====================
  true = 当前确实希望播放器发声。

  ⚠️ 只在「用户动作」边界改写：`play()` / `setMusicUrl()` 置 true，
  `pause()` / `stop()` 置 false。**不能由播放器状态事件驱动** —— 正常切歌时
  `handlePlay()` 会先 `setStop()` + `app_event.pause()`，那一刻 `playerState.isPlay`
  也是 false，拿它当判据会把每一次合法切歌都误判成「暂停态」。

  为什么要这个标记：暂停态下 seek（拖进度条）会让 ExoPlayer 进入 STATE_BUFFERING，
  而 `ExoPlayback.getState()`（node_modules/react-native-track-player/.../ExoPlayback.java:250）
  对 `STATE_BUFFERING && !playWhenReady` 返回 STATE_CONNECTING ⇒ JS 收到 `playerLoadstart`。
  若照旧启动「加载失败」25s 计时（`core/init/player/playerEvent.ts`），到点会走
  handleError → 失败策略 → `setResource()` → `handlePlayMusic()` 里那句硬编码的
  `TrackPlayer.play()`（`plugins/player/playList.ts:295`），于是变成
  「暂停时拖进度条，约半分钟后突然自动播放」。用本标记把这条链在入口掐掉。
*/
let playIntent = false
export const setPlayIntent = (val: boolean) => {
  playIntent = val
}
export const getPlayIntent = () => playIntent

const RELAY_SOURCE_LABELS: Record<LX.OnlineSource, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  qs: '汽水',
}

const isRelayTarget = (target: unknown): target is LX.OnlineSource =>
  typeof target === 'string' && target !== 'none' && target in RELAY_SOURCE_LABELS

const resolveRelayMusic = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh: boolean,
  forceQishuiRelay = false,
  actualQishuiDuration?: number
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
    RelayTarget | undefined
  const preferredTarget = forceQishuiRelay
    ? settingState.setting['player.relayEnabled'] &&
      isRelayTarget(configuredTarget) &&
      configuredTarget !== source
      ? configuredTarget
      : 'tx'
    : configuredTarget
  const relayLog = (...messages: unknown[]) => console.log('RELAY_DIAG', timePrefix(), ...messages)

  const relayDecision = {
    enabled: settingState.setting['player.relayEnabled'],
    source,
    preferredTarget,
    configuredTarget,
    forceQishuiRelay,
    actualQishuiDuration,
    songId: currentMusicInfo.id,
    songName: currentMusicInfo.name,
    isRefresh,
  }
  if (!forceQishuiRelay && !settingState.setting['player.relayEnabled']) {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(总开关关闭)' })
    return null
  }
  if (source === 'local') {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(本地歌曲)' })
    return null
  }
  if (!isRelayTarget(preferredTarget) || preferredTarget === source) {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(首选目标无效)' })
    return null
  }
  if (preferredTarget === 'qs' && source !== 'qs') {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(非汽水来源禁止转播到汽水)' })
    return null
  }
  if (preferredTarget === 'qs' && !isQishuiEnabled()) {
    relayLog('转播决策', { ...relayDecision, 结果: '跳过(目标汽水平台未启用)' })
    return null
  }
  relayLog('转播决策', { ...relayDecision, 结果: '进入跨平台搜索' })

  try {
    const relayMusicInfo = forceQishuiRelay
      ? 'progress' in musicInfo
        ? {
            ...musicInfo,
            metadata: {
              ...musicInfo.metadata,
              musicInfo: { ...musicInfo.metadata.musicInfo, interval: '' },
            },
          }
        : { ...musicInfo, interval: '' }
      : musicInfo
    if (forceQishuiRelay) {
      relayLog('开始跨平台搜索', {
        source,
        preferredTarget,
        songId: currentMusicInfo.id,
        songName: currentMusicInfo.name,
        singer: currentMusicInfo.singer,
      })
    }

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
      relayLog('没有任何匹配平台，回退汽水', { source, preferredTarget })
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

    relayLog('转播失败，回退汽水', {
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

const readQishuiAudioDuration = async (url: string) => {
  const trackId = playerState.playMusicInfo.musicInfo?.meta?.songId
  const duration = getQsAudioDuration(trackId)
  return duration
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

// ==================== 同源重取（全项目唯一实现） ====================
// 「取 URL 失败」与「播放失败」两条触发路径共用这一份实现：
// 对同一首歌、同一音质清缓存重取，最多 2 次，每次兜底超时取「链接获取等待时长」。
// 开关：player.enableFailureStrategy（设置页「同源重取两次」）——此处是唯一读取点。
const SAME_SOURCE_RETRY_MAX = 2
// 单次重取的兜底超时：只兜「连 URL 都没取到」的空转，到点即推进（下一次重取 / 交给失败策略）。
// 不打断已进入播放加载的流程；被放弃的请求自身仍受 HTTP 超时约束，会自行结束。
// 与主流程超时共用设置页「链接获取等待时长」（player.mainProcessTimeout，单位秒，默认 8s）。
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

/** 同源重取：返回可用 URL；开关关闭或两次均失败时返回 null */
export const retrySameSourceUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  quality: LX.Quality,
  expectSongId?: string
): Promise<string | null> => {
  if (!settingState.setting['player.enableFailureStrategy']) return null

  const timeoutMs = getSameSourceRetryTimeoutMs()

  for (let i = 0; i < SAME_SOURCE_RETRY_MAX; i++) {
    if (global.lx.isPlayedStop) return null
    // 已换歌即中断，避免把上一首的重取结果用到新歌上
    if (expectSongId && playerState.playMusicInfo.musicInfo?.id !== expectSongId) return null
    const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
    console.log(
      `[同源重取] 第 ${i + 1}/${SAME_SOURCE_RETRY_MAX} 次 | ${currentMusicInfo.source} | 音质 ${quality} | 兜底 ${
        timeoutMs / 1000
      }s`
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
      console.log(`SAME_SOURCE_RETRY event=retry_succeeded attempt=${i + 1}`)
      return url
    }
    console.log(`SAME_SOURCE_RETRY event=retry_failed attempt=${i + 1} reason=empty_url`)
  }
  console.log('SAME_SOURCE_RETRY event=all_retry_failed action=failure_strategy')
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

// `allowDeadUrlRetry`：「验到 URL 已死」时是否允许再走一轮正常获取流程（见下方 !isValid 分支）。
// 只有本轮由本函数自己递归发起的那一次会传 false，防止无限重取。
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
  const isLocalMusic = currentMusicInfo.source === 'local'
  const toggleMusicInfo = currentMusicInfo.meta.toggleMusicInfo

  let url: string | null = null
  let resolvedMusicInfo: LX.Music.MusicInfo | LX.Download.ListItem = musicInfo

  if (!isLocalMusic && toggleMusicInfo) {
    try {
      url = await getMusicUrl({
        musicInfo: toggleMusicInfo,
        quality: selectedQuality,
        isRefresh,
        allowToggleSource: false,
      })
      if (url) resolvedMusicInfo = toggleMusicInfo
    } catch {}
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
    } catch {}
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
  }

  if (!url) {
    // 取 URL 失败 → 同源重取（与「播放失败」共用同一实现，最多 2 次）
    url = await retrySameSourceUrl(musicInfo, selectedQuality, currentMusicInfo.id)
  }

  if (!url) {
    // 断网兜底：取 URL 全链路失败（多为离线）时，查「歌曲 → 上次实际播放的 URL」映射，
    // 且该 URL 的音频确实在 ExoPlayer 缓存里（isCached 读原生索引，不发网络请求）→
    // 直接把旧 URL 喂给播放器。离线时 CacheDataSource 命中缓存不请求上游，
    // URL 里的签名过期不影响命中，已缓存过的歌即可离线续播。
    // 注意：传入 getPlayQuality 算出的真实意图音质（离线也能从歌曲本地音质表得出），
    // 而非用户偏好 selectedQuality——偏好可能是 master，但歌曲无该档会降级为 flac，
    // 用偏好去查会命中历史脏记录（把 flac 错标成 master）。
    // 开关联动：「启用URL缓存」关闭时跳过离线兜底，直接走失败策略（一个开关管两层缓存）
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
    console.log(`GET_MUSIC_PLAY_URL event=url_empty action=failure_strategy`)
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

  if (isWebDAVMusic || !/^https?:\/\//i.test(url) || resolvedMusicInfo.source === 'qs') {
    if (!isWebDAVMusic && resolvedMusicInfo.source !== 'qs') {
      console.log(`LOCAL_PLAYBACK event=direct_local_file action=skip_url_validation`)
    }
    if (resolvedMusicInfo.source === 'qs' && /^https?:\/\//i.test(url)) {
      console.log('QS_PLAYBACK event=http_direct_link action=skip_url_validation', { urlScheme: 'https' })
    }
    return resolvedMusicInfo.source === 'qs'
      ? { ...result, requestedQuality: selectedQuality, actualQuality: playerState.playQuality }
      : result
  }

  const requestedQuality = getPlayQuality(
    selectedQuality,
    resolvedMusicInfo as LX.Music.MusicInfoOnline
  )
  const qualitySizes = (resolvedMusicInfo as LX.Music.MusicInfoOnline).meta?._qualitys || {}
  const validation = await validateAudioUrl(
    url,
    requestedQuality,
    qualitySizes,
    (msg) => console.log(`URL_VALIDATE ${msg}`),
    { source: (resolvedMusicInfo as LX.Music.MusicInfoOnline).source }
  )
  const { valid: isValid, actualQuality, qualityConfidence } = validation
  if (isValid && actualQuality && QUALITY_RANK.includes(actualQuality as LX.Quality)) {
    if (playerState.playQuality !== actualQuality) {
      playerAction.setPlayQuality(actualQuality as LX.Quality)
    }
  }

  if (!isValid) {
    /*
      「验到 URL 已死」≠「播放失败」，两者不该走同一条路。

      缓存探活失败后 `online.ts` 会清缓存继续往下重新请求，但那条链只能自愈
      「取链接时命中过期缓存」一种情况；本轮 URL 也可能是刚取回来的（或探活因网络异常
      保守放行），此时只有走到播放器这一步验证才暴露 403（网易 CDN 路径首段就是签名
      过期时刻，实测 403 + `X-AUTH-MSG: auth failed - expired url`）。
      旧实现这里直接 `executeFailureStrategy`，第一顺位「降低音质」立刻把 master 降到
      下一档，于是表现为「重新申请却变成 SQ」。

      改为先按正常播放的取链接流程重跑一轮 —— 与首次播放完全同一份实现：
      清过期缓存 + 一次主路由（`getMusicUrl`）+ 两次同源重取（`retrySameSourceUrl`）。
      递归时 `isRefresh: true`：`online.ts` 会清缓存并跳过缓存短路分支，确保真打接口；
      `allowDeadUrlRetry: false` 保证只重取一轮，重取回来的 URL 若仍失效才交给失败策略。

      仅对「URL 层面」的失效重取（httpStatus >= 400：403 过期 / 404 / 410 …；
      或 error：连接失败、超时）。返回 200 却判无效的属于格式/内容问题
      （加密格式黑名单、非音频 Content-Type、大小对不上），重取同一个源没有意义，
      照旧直接交给失败策略。
    */
    // 离线/网络不通：validateAudioUrl 在 fetch 抛错时只回 error、无 httpStatus（见 urlValidator.ts:535），
    // 并非服务器明确 4xx 死链。此时递归重取必再失败、且会死循环刷屏；应直接尝试本地缓存。
    const isNetworkError = !!validation.error && validation.httpStatus == null
    if (isNetworkError) {
      console.log(`QUALITY_VALIDATE event=validation_error reason=offline_suspected action=fallback_local_cache error=${validation.error}`)
      // 优先：离线映射（按 源||id||音质 记录的、上次实际播放的 URL，且原生缓存确认有数据）。
      // 音质以 getPlayQuality 算出的真实意图音质为准（离线也能从歌曲本地音质表得出），
      // 避免用偏好去查命中历史脏记录（flac 错标 master）。
      // 开关联动：「启用URL缓存」关闭时跳过离线映射查找（一个开关管两层缓存）
      const enableCacheValidation = settingState.setting['player.enableCacheValidation']
      if (!enableCacheValidation) {
        console.log('OFFLINE_CACHE event=skipped reason=cache_disabled action=proceed_local_check')
      }
      const offlineCached = enableCacheValidation
        ? await getOfflineCachedUrl(musicInfo, requestedQuality)
        : null
      if (offlineCached) {
        console.log('CACHE_TRACE#4 OFFLINE_CACHE event=hit action=play_local_simple_cache', {
          songId: currentMusicInfo.id,
          source: currentMusicInfo.source,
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
      // 次选：插件可能已回缓存 URL（映射里没这首歌时），若原生缓存确认有数据，直接用。
      // 此时无更准来源，音质以用户请求音质兜底（质量保证与请求一致，仅缺实测确认）。
      const localCached = await isCached(url).catch(() => false)
      if (localCached) {
        console.log(`QUALITY_VALIDATE event=local_cache_hit action=offline_delivery quality_fallback=requested url=${url}`)
        return {
          ...result,
          requestedQuality,
          actualQuality: selectedQuality,
          qualityConfidence: 'guessed',
        } as MusicPlayUrlResult
      }
      // 本地无任何缓存：不再递归重取（离线重取必失败），直接降级，避免循环刷屏
      console.log(`QUALITY_VALIDATE event=url_invalid local_cache=miss action=quality_degrade`)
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
        `[音质验证] ❌ URL已失效 (httpStatus: ${validation.httpStatus ?? '无'}${
          validation.error ? `, error: ${validation.error}` : ''
        })，按正常流程清缓存重取（主路由 + 同源重取）`
      )
      setStatusText('链接已失效，重新获取')
      return await getMusicPlayUrl(musicInfo, true, isRetryed, allowToggleSource, false)
    }
    console.log(`QUALITY_VALIDATE event=url_invalid action=quality_degrade`)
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
// 转播诊断时间戳：与应用启动近似同轴，跨条日志可直接对照时序
const bootT0 = Date.now()
const timePrefix = () => `[+${Date.now() - bootT0}ms]`

export const setMusicUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh?: boolean,
  allowToggleSource?: boolean
) => {
  // 「解析并加载这首歌」= 本次一定要发声（本函数的所有调用方都是播放语义：
  // 切歌 / 点播放时重取 / 换音质重取）。详见文件顶部的 playIntent 说明。
  setPlayIntent(true)
  const originalMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  if (!isRefresh && !diffCurrentMusicInfo(musicInfo)) {
    return
  }

  // 真正开始取资源前清空「已提交解析 id」：保证只在本次成功提交后才置位，
  // 续播比对不会引用到上一首（或本次失败）的脏值。
  global.lx.playerResolvedMusicId = ''

  if (cancelDelayRetry) cancelDelayRetry()
  global.lx.gettingUrlId = createGettingUrlId(musicInfo)

  const getResolvedUrl = async () => {
    if (originalMusicInfo.source === 'qs') {
      const originalResult = await getMusicPlayUrl(musicInfo, isRefresh, false, allowToggleSource)
      if (!originalResult) return null

      const actualDuration = await readQishuiAudioDuration(originalResult.url)
      const shouldRelay =
        (actualDuration >= 27 && actualDuration <= 33) ||
        (actualDuration >= 57 && actualDuration <= 63)
      if (!shouldRelay) {
        return originalResult
      }

      const relayResult = await resolveRelayMusic(musicInfo, !!isRefresh, true, actualDuration)
      if (relayResult) {
        return {
          ...relayResult,
          actualSource: relayResult.musicInfo.source,
        }
      }
      return originalResult
    }

    const relayResult = await resolveRelayMusic(musicInfo, !!isRefresh)
    if (relayResult) {
      return {
        ...relayResult,
        actualSource: relayResult.musicInfo.source,
      }
    }

    const playResult = await getMusicPlayUrl(musicInfo, isRefresh, false, allowToggleSource)
    // 保留 getMusicPlayUrl 返回的真实实际音质(actualQuality)，切勿用用户偏好 playQuality 覆盖 ——
    // 否则会出现「实际播 SQ、界面显示母带」的音质张冠李戴。仅在真实音质缺失/无效时回退偏好。
    const resolved = playResult as MusicPlayUrlResult | null
    if (!resolved) return null
    const finalActualQuality =
      resolved.actualQuality && QUALITY_RANK.includes(resolved.actualQuality as LX.Quality)
        ? resolved.actualQuality
        : (playerState.playQuality as LX.Quality)
    // [音质诊断#A] getResolvedUrl 是唯一把音质交给 UI 的出口（在线/离线都过这里）。
    // 若 UI 显示与真实不符，看这里：actualQuality=UI最终显示；原始真实=来源层给的真实音质；
    // 请求=本次请求音质；用户偏好=设置里的 playQuality。
    console.log(`QUALITY_DIAG#A event=final_ui_quality actual=${finalActualQuality} raw=${resolved.actualQuality} requested=${resolved.requestedQuality} preferred=${playerState.playQuality}`)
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
      // [音质诊断#B] 离线映射记录用的 effectiveQuality 来源拆解：
      // 原始真实=来源层真实音质；请求=本次请求音质；偏好=设置 playQuality。
      console.log(`QUALITY_DIAG#B event=record_quality effective=${effectiveQuality} raw=${result.actualQuality} requested=${result.requestedQuality} preferred=${playerState.playQuality}`)
      if (playerState.playQuality !== effectiveQuality) {
        playerAction.setPlayQuality(effectiveQuality)
      }
      playerAction.setActualSource(result.actualSource)
      // 记录上一次成功提交的解析后轨道 id（可能来自切换平台，如 tx_xxx），
      // 供续播 play() 精确比对：平台切换后轨道前缀与原始歌曲裸 id 不一致，
      // 不能用 startsWith(originalId) 判定，否则会被误判 mismatch 而重跑失败策略。
      global.lx.playerResolvedMusicId = result.musicInfo.id

      global.lx.gettingUrlId = ''
      clearLoadTimeout()
      setStatusText('')
      setResource(result.musicInfo, result.url, playerState.progress.nowPlayTime)
      // 记录「歌曲 → 本次实际播放 URL」映射，供断网时走离线缓存兜底（offlineUrlMap.ts）。
      // 开关联动：「启用URL缓存」关闭时不记录——一个开关管住离线兜底功能的读写两侧
      if (settingState.setting['player.enableCacheValidation']) {
        recordOfflineUrl(musicInfo, result.url, effectiveQuality)
      } else {
        console.log(`OFFLINE_CACHE event=record_skipped reason=cache_disabled song_id=${musicInfo.id} source=${originalMusicInfo.source}`)
      }
      // [缓存追踪#2] 本次提交的 URL 即 ExoPlayer SimpleCache 的缓存 key（完整 URL 字符串），
      // 播放器将对它边播边缓存（仅在线 HTTP 直链；本地文件不走缓存）
      console.log(`CACHE_TRACE#2 event=submit_play_url song_id=${musicInfo.id} source=${originalMusicInfo.source} quality=${effectiveQuality} url=${result.url}`)
      // [缓存追踪#3] 15 秒后回查该 URL 是否已在缓存索引里：false→true 即证明「边播边写缓存」，
      // 只查原生索引不发网络请求
      setTimeout(() => {
        void isCached(result.url).then((ok: boolean) => {
          console.log(`CACHE_TRACE#3 event=cache_lookup_after_playback song_id=${musicInfo.id} is_cached=${ok}`)
        })
      }, 15_000)

      preloadLog.info(`Current song URL ready, triggering preload`)
      startPreload()
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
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

const handleRestorePlay = async (restorePlayInfo: LX.Player.SavedPlayInfo) => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return

  // ⚠️ 启动恢复播放时必须把运行态音质初始化成「当前平台 / 全局」的设置值。
  // playerState.playQuality 的初值是硬编码的 '320k'（=HQ 徽标），而恢复分支在 handlePlay
  // 里提前 return，走不到下面的 getPreferredQuality 重置逻辑；不补这一步的话，
  // 重启后无论哪个平台都会显示/播放 HQ（点播放取 URL 也是读这个值），直到切歌才被纠正。
  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const preferredQuality = getPreferredQuality(currentMusicInfo.source as LX.OnlineSource)
  if (playerState.playQuality !== preferredQuality) {
    console.log(`STARTUP_RESTORE event=init_quality from=${playerState.playQuality} to=${preferredQuality}`)
    playerAction.setPlayQuality(preferredQuality)
  }

  setTimeout(() => {
    global.app_event.setProgress(restorePlayInfo.time, restorePlayInfo.maxTime)
  })

  const playMusicInfo = playerState.playMusicInfo

  void initTrackInfo(musicInfo, playerState.musicInfo)

  void getPicPath({ musicInfo, listId: playMusicInfo.listId }).then((url: string) => {
    if (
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
      if (musicInfo.id != playMusicInfo.musicInfo?.id) return
      setMusicInfo({
        lrc: lyricInfo.lyric,
        tlrc: lyricInfo.tlyric,
        lxlrc: lyricInfo.lxlyric,
        rlrc: lyricInfo.rlyric,
        rawlrc: lyricInfo.rawlrcInfo.lyric,
      })
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      console.log(err instanceof Error ? err.message : err)
      if (musicInfo.id != playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}

// 连点时每击必须立即开始取链：防抖会把快速连点的取链推迟到「最后一击 + 窗口期」，
// 表现为点了没反应、隔一秒才加载（原项目即无防抖、每击并发）。
// 并发安全由 gettingUrlId 过期标记保证：新击更新标记，旧取链的响应回来时自动丢弃。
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

  void getLyricInfo({ musicInfo })
    .then((lyricInfo) => {
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setMusicInfo({
        lrc: lyricInfo.lyric,
        tlrc: lyricInfo.tlyric,
        lxlrc: lyricInfo.lxlyric,
        rlrc: lyricInfo.rlyric,
        rawlrc: lyricInfo.rawlrcInfo.lyric,
      })
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      console.log(err instanceof Error ? err.message : err)
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })
}

export const handlePlay = async () => {
  if (!isInitialized()) {
    await checkNotificationPermission()
    void checkIgnoringBatteryOptimization()
    await playerInitial({
      volume: settingState.setting['player.volume'],
      playRate: settingState.setting['player.playbackRate'],
      cacheSize: settingState.setting['player.cacheSize']
        ? parseInt(settingState.setting['player.cacheSize'])
        : 0,
      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
    })
  }

  global.lx.playerError = false
  global.lx.isPlayedStop &&= false
  resetRandomNextMusicInfo()

  if (global.lx.restorePlayInfo) {
    void handleRestorePlay(global.lx.restorePlayInfo)
    global.lx.restorePlayInfo = null
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo

  if (!musicInfo) return
  // 按当前平台的播放音质设置初始化下一首
  const globalDefaultQuality = getPreferredQuality(musicInfo.source)
  if (playerState.playQuality !== globalDefaultQuality) {
    console.log(`TRACK_CHANGE event=reset_quality from=${playerState.playQuality} to=${globalDefaultQuality}`)
    resetQualitySelectionDedup()
    playerAction.setPlayQuality(globalDefaultQuality)
  }

  await setStop()
  global.app_event.pause()

  clearDelayNextTimeout()
  clearLoadTimeout()

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)

  debouncePlay(musicInfo)
}

/**
 * Play song in list
 * @param listId list id
 * @param index song position to play
 */
export const playList = async (listId: string, index: number) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId)
    clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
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

const handlePlayNext = async (playMusicInfo: LX.Player.PlayMusicInfo) => {
  setPlayMusicInfo(playMusicInfo.listId, playMusicInfo.musicInfo, playMusicInfo.isTempPlay)
  await handlePlay()
}
/**
 * Play next song
 * @param isAutoToggle whether auto toggle
 * @returns
 */
export const playNext = async (isAutoToggle = false): Promise<void> => {
  if (playerState.tempPlayList.length) {
    const playMusicInfo = playerState.tempPlayList[0]
    removeTempPlayList(0)
    await handlePlayNext(playMusicInfo)
    return
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) {
    const randomInfo = randomNextMusicInfo.info
    randomNextMusicInfo.info = null
    await handlePlayNext(randomInfo)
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
      await handlePlayNext(playedList[index])
      return
    }
  }
  if (randomNextMusicInfo.info) {
    await handlePlayNext(randomNextMusicInfo.info)
    return
  }
  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) {
    if (currentList.length > 0) {
      const nextIndex = (playInfo.playerPlayIndex + 1) % currentList.length
      await handlePlayNext({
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
  switch (togglePlayMethod) {
    case 'list':
    case 'none':
    case 'heartbeat':
      togglePlayMethod = 'listLoop' as any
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
      // 单曲循环：仅「自动连播」（当前曲自然播完）时重播当前曲；
      // 用户手动点「下一首」应切到下一首（listLoop 行为），否则永远无法跳出单曲循环
      if (isAutoToggle) break
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    default:
      nextIndex = -1
      return
  }
  if (nextIndex < 0) return

  await handlePlayNext({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * Play previous song
 */
export const playPrev = async (isAutoToggle = false): Promise<void> => {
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
      await handlePlayNext(playedList[index])
      return
    }
  }

  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: false,
  })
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

  await handlePlayNext({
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

  // 用户明确要求发声 → 置位播放意图（下面两个分支都会真的让播放器播起来）。
  setPlayIntent(true)

  const currentMusicInfo = playerState.playMusicInfo.musicInfo
  const currentId =
    'progress' in currentMusicInfo ? currentMusicInfo.metadata.musicInfo.id : currentMusicInfo.id

  const loadedTrackId = global.lx.playerTrackId || ''
  // 轨道 id 形如 `${musicId}__//${random}__//${url}`，取出 musicId 部分再比对。
  const loadedMusicId = loadedTrackId.split('__//')[0]
  const resolvedMusicId = global.lx.playerResolvedMusicId
  // 精确匹配：已加载轨道就是本次成功提交的解析后轨道（含平台切换后的 tx_xxx 等）。
  // 兜底 startsWith(originalId)：解析 id 尚未置位（如取资源失败）时，按原始歌曲裸 id 判定。
  // 两者都不满足才视为真 mismatch → 重取，避免平台切换后误判导致续播重跑失败策略。
  const isTrackMismatch =
    !isEmpty() && loadedMusicId !== resolvedMusicId && !loadedMusicId.startsWith(currentId)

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
  // 用户明确要求停下 → 撤销播放意图。此后暂停态下的 seek 只改位置，不再被当成「加载中」。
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
