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
} from '@/core/music/utils'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { executeFailureStrategy, type FailureStrategyResult } from './playerErrorHandler'
import { requestMsg } from '@/utils/message'
import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import { startPreload } from './preload'
import { preloadLog } from '@/utils/preloadLog'
import { webDAVLog } from '@/core/webdavMusic/logger'
import BackgroundTimer from 'react-native-background-timer'
import {
  checkIgnoringBatteryOptimization,
  checkNotificationPermission,
  debounceBackgroundTimer,
} from '@/utils/tools'
import { isQishuiEnabled } from '@/core/qishui'
import { getQsAudioDuration } from '@/utils/musicSdk/qs'
type RelayTarget = LX.OnlineSource | 'none'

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
  const relayLog = (...messages: unknown[]) => console.log('[转播诊断]', ...messages)

  relayLog('进入转播决策', {
    enabled: settingState.setting['player.relayEnabled'],
    source,
    preferredTarget,
    configuredTarget,
    forceQishuiRelay,
    actualQishuiDuration,
    songId: currentMusicInfo.id,
    songName: currentMusicInfo.name,
    isRefresh,
  })
  if (!forceQishuiRelay && !settingState.setting['player.relayEnabled']) {
    relayLog('跳过转播：总开关关闭')
    return null
  }
  if (source === 'local') {
    relayLog('跳过转播：本地歌曲')
    return null
  }
  if (!isRelayTarget(preferredTarget) || preferredTarget === source) {
    relayLog('跳过转播：首选目标无效', { source, preferredTarget })
    return null
  }
  if (preferredTarget === 'qs' && source !== 'qs') {
    relayLog('跳过转播：非汽水来源禁止转播到汽水', { source, preferredTarget })
    return null
  }
  if (preferredTarget === 'qs' && !isQishuiEnabled()) {
    relayLog('跳过转播：目标汽水平台未启用', { source, preferredTarget })
    return null
  }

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
      console.log('[汽水自动转播] 开始搜索全部候选平台', {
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

    if (!preferredCandidate) {
      console.log('[汽水自动转播] 首选平台未匹配，进入备用匹配', {
        source,
        preferredTarget,
        fallbackCandidates: fallbackCandidates.map((item) => item.source),
      })
    }
    if (!candidates.length) {
      console.log('[汽水自动转播] 没有任何匹配平台，回退汽水', {
        source,
        preferredTarget,
      })
      return null
    }

    console.log('[汽水自动转播] 按现有匹配优先级准备尝试平台', {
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
      console.log('[汽水自动转播] 尝试平台', {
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
          requestedQuality,
          actualQuality,
          urlScheme: url.split(':', 1)[0],
        })
        if (forceQishuiRelay) {
          console.log('[汽水自动转播] 转播成功', {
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
          })
        }
        return {
          url,
          musicInfo: { ...matchedMusicInfo, id: currentMusicInfo.id },
          requestedQuality,
          actualQuality,
          qualityConfidence,
        }
      } catch (error: unknown) {
        console.log('[汽水自动转播] 平台尝试失败，继续下一个候选', {
          source,
          target,
          preferredTarget,
          phase: target === preferredTarget ? 'preferred' : 'fallback',
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    console.log('[汽水自动转播] 两阶段转播均失败，回退汽水', {
      source,
      preferredTarget,
      candidates: candidates.map((item) => item.source),
    })
    return null
  } catch (error: unknown) {
    relayLog('转播异常，回退原始播放', {
      source,
      preferredTarget,
      error: error instanceof Error ? error.message : String(error),
    })
    if (forceQishuiRelay) {
      console.log('[汽水自动转播] 转播异常，回退汽水', {
        source,
        preferredTarget,
        songId: currentMusicInfo.id,
        songName: currentMusicInfo.name,
        error: error instanceof Error ? error.message : String(error),
      })
    }
    return null
  }
}

const readQishuiAudioDuration = async (url: string) => {
  const trackId = playerState.playMusicInfo.musicInfo?.meta?.songId
  const duration = getQsAudioDuration(trackId)
  console.log('[汽水自动转播] 读取HTTP资源实际时长', { trackId, duration, urlScheme: 'https' })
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
      console.log(`[同源重取] ✅ 第 ${i + 1} 次成功`)
      return url
    }
    console.log(`[同源重取] ❌ 第 ${i + 1} 次未取到 URL`)
  }
  console.log('[同源重取] 两次均未取到 URL，交给失败策略')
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
  allowToggleSource?: boolean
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
    console.log(`[getMusicPlayUrl] ❌ URL 为空，执行失败策略`)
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
      console.log(`[本地] 本地文件直链播放，跳过URL验证`)
    }
    if (resolvedMusicInfo.source === 'qs' && /^https?:\/\//i.test(url)) {
      console.log('[汽水播放] HTTP直链跳过通用URL验证，交给播放器', { urlScheme: 'https' })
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
  const {
    valid: isValid,
    actualQuality,
    qualityConfidence,
  } = await validateAudioUrl(
    url,
    requestedQuality,
    qualitySizes,
    (msg) => console.log(`[URL验证] ${msg}`),
    { source: resolvedMusicInfo.source }
  )
  console.log('[播放诊断] 普通播放URL音质解析', {
    source: resolvedMusicInfo.source,
    playerQuality: selectedQuality,
    requestedQuality,
    availableQualities: Object.keys(qualitySizes),
    actualQuality,
    qualityConfidence,
    validationPassed: isValid,
  })

  if (!isValid) {
    console.log(`[音质验证] ❌ URL验证失败，触发降级策略`)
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

  if (actualQuality && QUALITY_RANK.includes(actualQuality as LX.Quality)) {
    if (playerState.playQuality !== actualQuality) {
      const qualityLabel =
        qualityConfidence === 'suspected' ? `${actualQuality}(疑似)` : actualQuality
      console.log(`[音质确认] ${playerState.playQuality} -> ${qualityLabel}`)
      playerAction.setPlayQuality(actualQuality as LX.Quality)
    }
  }

  console.log(`[音质验证] ✅ URL验证通过`)
  return {
    ...result,
    requestedQuality,
    actualQuality: actualQuality as string | undefined,
    qualityConfidence,
  } as MusicPlayUrlResult
}
const playLog = (...messages: unknown[]) => console.log('[播放诊断]', ...messages)

export const setMusicUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh?: boolean,
  allowToggleSource?: boolean
) => {
  const originalMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  playLog('开始获取播放资源', {
    songId: musicInfo.id,
    songName: originalMusicInfo.name,
    source: originalMusicInfo.source,
    isRefresh: !!isRefresh,
    relayEnabled: settingState.setting['player.relayEnabled'],
    relayMapping: settingState.setting['player.relayBySource'][originalMusicInfo.source],
    playerQuality: playerState.playQuality,
  })
  if (!isRefresh && !diffCurrentMusicInfo(musicInfo)) {
    playLog('取消获取：当前歌曲状态已变化', { songId: musicInfo.id })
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
      console.log('[汽水自动转播] 实际资源判定（先于转播配置）', {
        songId: musicInfo.id,
        songName: originalMusicInfo.name,
        metadataInterval: originalMusicInfo.interval,
        actualDuration,
        shouldRelay,
      })
      if (!shouldRelay) {
        console.log('[汽水自动转播] 实际时长不在27-33秒或57-63秒范围内，直接播放汽水', {
          songId: musicInfo.id,
          actualDuration,
        })
        return originalResult
      }

      const relayResult = await resolveRelayMusic(musicInfo, !!isRefresh, true, actualDuration)
      if (relayResult) {
        return {
          ...relayResult,
          actualSource: relayResult.musicInfo.source,
        }
      }
      console.log('[汽水自动转播] 转播失败，使用已获取的汽水原资源', {
        songId: musicInfo.id,
        actualDuration,
      })
      return originalResult
    }

    const relayResult = await resolveRelayMusic(musicInfo, !!isRefresh)
    if (relayResult) {
      return {
        ...relayResult,
        actualSource: relayResult.musicInfo.source,
      }
    }

    playLog('转播未返回结果，进入原始播放流程', {
      source: originalMusicInfo.source,
      playerQuality: playerState.playQuality,
    })
    const playResult = await getMusicPlayUrl(musicInfo, isRefresh, false, allowToggleSource)
    return playResult
      ? {
          ...playResult,
          requestedQuality: playerState.playQuality,
          actualQuality: playerState.playQuality,
          qualityConfidence: undefined,
        }
      : null
  }

  void getResolvedUrl()
    .then((result) => {
      if (!result) {
        playLog('播放资源解析无结果', { songId: musicInfo.id })
        return
      }
      const currentMusicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo.id !== currentMusicInfo?.id) {
        playLog('丢弃过期播放结果', {
          requestedSongId: musicInfo.id,
          currentSongId: currentMusicInfo?.id,
        })
        setStatusText('')
        return
      }

      const effectiveQuality =
        result.actualQuality && QUALITY_RANK.includes(result.actualQuality as LX.Quality)
          ? (result.actualQuality as LX.Quality)
          : result.requestedQuality
      if (playerState.playQuality !== effectiveQuality) {
        playerAction.setPlayQuality(effectiveQuality)
      }
      playerAction.setActualSource(result.actualSource)
      // 记录上一次成功提交的解析后轨道 id（可能来自切换平台，如 tx_xxx），
      // 供续播 play() 精确比对：平台切换后轨道前缀与原始歌曲裸 id 不一致，
      // 不能用 startsWith(originalId) 判定，否则会被误判 mismatch 而重跑失败策略。
      global.lx.playerResolvedMusicId = result.musicInfo.id
      playLog('最终提交TrackPlayer', {
        originalSongId: musicInfo.id,
        trackSongId: result.musicInfo.id,
        originalSource: originalMusicInfo.source,
        actualSource: result.actualSource,
        resultSource:
          'progress' in result.musicInfo
            ? result.musicInfo.metadata.musicInfo.source
            : result.musicInfo.source,
        requestedQuality: result.requestedQuality,
        actualQuality: result.actualQuality,
        effectiveQuality,
        qualityConfidence: result.qualityConfidence,
        urlScheme: result.url.split(':', 1)[0],
        urlLength: result.url.length,
      })

      global.lx.gettingUrlId = ''
      clearLoadTimeout()
      setStatusText('')
      setResource(result.musicInfo, result.url, playerState.progress.nowPlayTime)

      preloadLog.info(`Current song URL ready, triggering preload`)
      startPreload()
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      playLog('播放资源解析异常', { songId: musicInfo.id, error: message })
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
    console.log(`[启动恢复] 初始化音质: ${playerState.playQuality} -> ${preferredQuality}`)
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
      if (musicInfo.source === 'wy') {
        console.log('[网易歌词诊断] 播放器收到最终歌词', {
          songId: musicInfo.id,
          source: musicInfo.source,
          lyricLength: lyricInfo.lyric?.length ?? 0,
          translationLength: lyricInfo.tlyric?.length ?? 0,
          romanLength: lyricInfo.rlyric?.length ?? 0,
          romanTimedLines:
            lyricInfo.rlyric?.split(/\r\n|\n|\r/).filter((line) => /^\[[\d:.]+\]/.test(line)).length ?? 0,
          rawRomanLength: lyricInfo.rawlrcInfo?.rlyric?.length ?? 0,
          rawRomanTimedLines:
            lyricInfo.rawlrcInfo?.rlyric
              ?.split(/\r\n|\n|\r/)
              .filter((line) => /^\[[\d:.]+\]/.test(line)).length ?? 0,
          wordLyricLength: lyricInfo.lxlyric?.length ?? 0,
        })
      }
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
      console.log(err)
      if (musicInfo.id != playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}

const debouncePlay = debounceBackgroundTimer((musicInfo: LX.Player.PlayMusic) => {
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
      if (musicInfo.source === 'wy') {
        console.log('[网易歌词诊断] 播放器收到最终歌词', {
          songId: musicInfo.id,
          source: musicInfo.source,
          lyricLength: lyricInfo.lyric?.length ?? 0,
          translationLength: lyricInfo.tlyric?.length ?? 0,
          romanLength: lyricInfo.rlyric?.length ?? 0,
          romanTimedLines:
            lyricInfo.rlyric?.split(/\r\n|\n|\r/).filter((line) => /^\[[\d:.]+\]/.test(line)).length ?? 0,
          rawRomanLength: lyricInfo.rawlrcInfo?.rlyric?.length ?? 0,
          rawRomanTimedLines:
            lyricInfo.rawlrcInfo?.rlyric
              ?.split(/\r\n|\n|\r/)
              .filter((line) => /^\[[\d:.]+\]/.test(line))
              .length ?? 0,
          wordLyricLength: lyricInfo.lxlyric?.length ?? 0,
        })
      }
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
      console.log(err)
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })
}, 200)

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
    console.log(`[切歌] 重置音质: ${playerState.playQuality} -> ${globalDefaultQuality}`)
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
  await setPause()
}

/**
 * Stop playback
 */
export const stop = async () => {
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
