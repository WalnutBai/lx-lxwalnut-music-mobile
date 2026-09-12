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
import { executeFailureStrategy } from './playerErrorHandler'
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
type RelayTarget = LX.OnlineSource | 'none'

const RELAY_SOURCE_LABELS: Record<LX.OnlineSource, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  qs: '汽水',
}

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
  const target = settingState.setting['player.relayBySource'][source] as RelayTarget | undefined
  const relayLog = (...messages: unknown[]) => console.log('[转播诊断]', ...messages)

  relayLog('进入转播决策', {
    enabled: settingState.setting['player.relayEnabled'],
    source,
    target,
    songId: currentMusicInfo.id,
    songName: currentMusicInfo.name,
    isRefresh,
  })
  if (!settingState.setting['player.relayEnabled']) {
    relayLog('跳过转播：总开关关闭')
    return null
  }
  if (source === 'local') {
    relayLog('跳过转播：本地歌曲')
    return null
  }
  if (!target || target === 'none' || target === source || !(target in RELAY_SOURCE_LABELS)) {
    relayLog('跳过转播：当前来源没有有效目标', { source, target })
    return null
  }
  if (target === 'qs' && !isQishuiEnabled()) {
    relayLog('跳过转播：目标汽水平台未启用', { source, target })
    return null
  }

  try {
    const matchedSources = await getOtherSource(musicInfo, isRefresh)
    relayLog('跨平台搜索完成', {
      source,
      target,
      count: matchedSources.length,
      sources: matchedSources.map((item) => item.source),
    })
    const matchedMusicInfo = matchedSources.find((item) => item.source === target)
    if (!matchedMusicInfo) {
      relayLog('未找到目标平台匹配歌曲', { source, target })
      return null
    }

    const preferredQuality = getPreferredQuality(target)
    const requestedQuality = getPlayQuality(preferredQuality, matchedMusicInfo)
    const qualitySizes = matchedMusicInfo.meta?._qualitys ?? {}
    relayLog('找到目标平台歌曲', {
      source,
      target,
      targetSongId: matchedMusicInfo.id,
      targetSongName: matchedMusicInfo.name,
      targetSinger: matchedMusicInfo.singer,
      preferredQuality,
      requestedQuality,
      availableQualities: Object.keys(qualitySizes),
    })

    const url = await getMusicUrl({
      musicInfo: matchedMusicInfo,
      isRefresh,
      quality: requestedQuality,
      allowToggleSource: false,
    })
    if (!url) {
      relayLog('目标平台取链返回空', { source, target, requestedQuality })
      return null
    }

    let actualQuality: string | undefined = requestedQuality
    let qualityConfidence: 'confirmed' | 'suspected' | undefined
    if (/^https?:\/\//i.test(url)) {
      const validation = await validateAudioUrl(url, requestedQuality, qualitySizes, undefined, {
        source: target,
      })
      actualQuality = validation.actualQuality ?? requestedQuality
      qualityConfidence = validation.qualityConfidence
      relayLog('目标URL音质验证', {
        source,
        target,
        requestedQuality,
        actualQuality,
        qualityConfidence,
        validationPassed: validation.valid,
        actualSize: validation.actualSize,
        format: validation.format,
        httpStatus: validation.httpStatus,
      })
      if (!validation.valid) return null
    }

    relayLog('目标平台取链成功', {
      source,
      target,
      requestedQuality,
      actualQuality,
      urlScheme: url.split(':', 1)[0],
      urlLength: url.length,
    })
    return {
      url,
      musicInfo: { ...matchedMusicInfo, id: currentMusicInfo.id },
      requestedQuality,
      actualQuality,
      qualityConfidence,
    }
  } catch (error: unknown) {
    relayLog('转播异常，回退原始播放', {
      source,
      target,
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

let cancelDelayRetry: (() => void) | null = null
const delayRetry = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false
): Promise<string | null> => {
  return new Promise<string | null>((resolve, reject) => {
    const time = 3
    setStatusText(global.i18n.t('player__getting_url_delay_retry', { time }))
    const tiemout = setTimeout(() => {
      getMusicPlayUrl(musicInfo, isRefresh, true)
        .then((result) => {
          cancelDelayRetry = null
          setStatusText('')
          resolve(result)
        })
        .catch(async (err: any) => {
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
): Promise<string | null> => {
  // this.musicInfo.url = await getMusicPlayUrl(targetSong, type)
  setStatusText(global.i18n.t('player__getting_url'))
  addLoadTimeout()

  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const selectedQuality = playerState.playQuality
  const isWebDAVMusic =
    'webdav' in currentMusicInfo.meta && (currentMusicInfo.meta as any).webdav === true

  // WebDAV 直链流式播放：不需要检查本地文件，直接获取流式 URL
  // const type = getPlayType(settingState.setting['player.isPlayHighQuality'], musicInfo)
  const isLocalMusic = currentMusicInfo.source === 'local'
  const toggleMusicInfo = currentMusicInfo.meta.toggleMusicInfo

  // 本地歌曲优先用「本地文件」播放（离线可播）；在线匹配版本(toggleMusicInfo)仅作本地文件不可用时的后备。
  // 非本地歌曲维持原逻辑：优先使用在线匹配版本。
  return (
    !isLocalMusic && toggleMusicInfo
      ? getMusicUrl({
          musicInfo: toggleMusicInfo,
          quality: selectedQuality,
          isRefresh,
          allowToggleSource: false,
        })
      : Promise.reject(new Error('not found'))
  )
    .catch(async () => {
      const urlFetcher = {
        musicInfo,
        quality: selectedQuality,
        isRefresh,
        allowToggleSource: false,
        onToggleSource(mInfo?: LX.Music.MusicInfoOnline) {
          if (diffCurrentMusicInfo(musicInfo)) return
          setStatusText(global.i18n.t('toggle_source_try'))
        },
      }
      // 先尝试本地文件（本地歌）/ 原始歌曲 URL
      const localOrOnlineUrl = await getMusicUrl(urlFetcher).catch(() => null)
      if (localOrOnlineUrl) return localOrOnlineUrl
      // 本地歌且本地文件不可用：退回在线匹配版本（仅在线时可用）
      if (isLocalMusic && toggleMusicInfo) {
        return getMusicUrl({
          musicInfo: toggleMusicInfo,
          quality: selectedQuality,
          isRefresh,
          allowToggleSource: false,
        })
      }
      return null
    })
    .then(async (url) => {
      // 当 isRefresh=true (音质切换) 时，只检查歌曲是否切换，不检查播放状态
      const hasMusicChanged =
        createGettingUrlId(musicInfo) != global.lx.gettingUrlId ||
        musicInfo.id != playerState.playMusicInfo.musicInfo?.id
      if (global.lx.isPlayedStop || (!isRefresh && hasMusicChanged)) {
        return null
      }
      if (!url) {
        console.log(`[getMusicPlayUrl] ❌ URL 为空，执行失败策略`)
        const strategyResult = await executeFailureStrategy(
          musicInfo,
          isRefresh,
          new Error('URL为空'),
          undefined,
          0,
          allowToggleSource
        )
        return strategyResult?.url ?? null
      }

      // WebDAV 歌曲使用直链流式播放，跳过 HTTP URL 验证（需要 Basic Auth，验证器不带认证头）
      if (isWebDAVMusic) {
        return url
      }

      // 本地歌曲使用本地文件播放：本地路径（/storage/... 或 file://）不是 http(s)，
      // 无需也无法做 HTTP 音质验证，直接播放
      if (!/^https?:\/\//i.test(url)) {
        console.log(`[本地] 本地文件直链播放，跳过URL验证`)
        return url
      }

      const preferredQuality = selectedQuality
      const requestedQuality = getPlayQuality(preferredQuality, currentMusicInfo)
      const qualitySizes = currentMusicInfo.meta?._qualitys || {}
      const {
        valid: isValid,
        actualQuality,
        qualityConfidence,
      } = await validateAudioUrl(
        url,
        requestedQuality,
        qualitySizes,
        (msg) => console.log(`[URL验证] ${msg}`),
        { source: currentMusicInfo.source }
      )
      console.log('[播放诊断] 普通播放URL音质解析', {
        source: currentMusicInfo.source,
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
        const strategyResult = await executeFailureStrategy(
          musicInfo,
          isRefresh,
          new Error('URL验证失败'),
          undefined,
          0,
          allowToggleSource
        )
        return strategyResult?.url ?? null
      }

      if (actualQuality && QUALITY_RANK.includes(actualQuality as LX.Quality)) {
        // 疑似=等于：confirmed 或 suspected 都让实际音质生效（音质标注与实际一致）。
        // 请求 master 实际疑似 128k → 直接按 128k 标注播放，不拦截不重试。
        if (playerState.playQuality !== actualQuality) {
          const qualityLabel =
            qualityConfidence === 'suspected' ? `${actualQuality}(疑似)` : actualQuality
          console.log(`[音质确认] ${playerState.playQuality} -> ${qualityLabel}`)
          playerAction.setPlayQuality(actualQuality as LX.Quality)
        }
      } else if (actualQuality) {
        console.log(`[音质验证] ℹ️ 真实音质为未知档位: ${actualQuality}；不改变播放音质状态`)
      }

      console.log(`[音质验证] ✅ URL验证通过`)
      return url
    })
    .catch(async (err) => {
      console.log(`[getMusicPlayUrl] 失败: ${err?.message || err}`)

      const hasMusicChanged =
        createGettingUrlId(musicInfo) != global.lx.gettingUrlId ||
        musicInfo.id != playerState.playMusicInfo.musicInfo?.id
      if (
        global.lx.isPlayedStop ||
        (!isRefresh && hasMusicChanged) ||
        err.message == requestMsg.cancelRequest
      ) {
        return null
      }

      if (allowToggleSource !== false && err.message == requestMsg.tooManyRequests) {
        console.log(`[getMusicPlayUrl] 限流，3秒后重试`)
        return delayRetry(musicInfo, isRefresh)
      }

      console.log(`[getMusicPlayUrl] 执行失败策略`)
      const strategyResult = await executeFailureStrategy(
        musicInfo,
        isRefresh,
        err,
        undefined,
        0,
        allowToggleSource
      )
      return strategyResult?.url ?? null
    })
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

    playLog('转播未返回结果，进入原始播放流程', {
      source: originalMusicInfo.source,
      playerQuality: playerState.playQuality,
    })
    const url = await getMusicPlayUrl(musicInfo, isRefresh, false, allowToggleSource)
    return url
      ? {
          url,
          musicInfo,
          actualSource: null,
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
  const isTrackMismatch = !isEmpty() && !loadedTrackId.startsWith(currentId)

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
