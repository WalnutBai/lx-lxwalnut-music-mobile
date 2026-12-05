import TrackPlayer, { Capability, Event, RepeatMode, State } from 'react-native-track-player'
import BackgroundTimer from 'react-native-background-timer'
import { playMusic as handlePlayMusic } from './playList'
import {
  existsFile,
  moveFile,
  privateStorageDirectoryPath,
  temporaryDirectoryPath,
} from '@/utils/fs'
import { toast } from '@/utils/tools'
import settingState from '@/store/setting/state'

export { useBufferProgress } from './hook'

export const isRestoreTrackId = (trackId = global.lx.playerTrackId) =>
  !!trackId && trackId.endsWith('//default//restorePlay')
export const isEmpty = (trackId = global.lx.playerTrackId) =>
  !trackId || trackId.endsWith('//default') || isRestoreTrackId(trackId)
export const isTempId = isEmpty

const playMusic = ((
  fn: (musicInfo: LX.Player.PlayMusic, url: string, time: number, shouldPlay?: () => boolean) => void,
  delay = 800
) => {
  let delayTimer: number | null = null
  let isDelayRun = false
  let timer: number | null = null
  let _musicInfo: LX.Player.PlayMusic | null = null
  let _url = ''
  let _time = 0
  let _shouldPlay: (() => boolean) | undefined
  return (musicInfo: LX.Player.PlayMusic, url: string, time: number, shouldPlay?: () => boolean) => {
    _musicInfo = musicInfo
    _url = url
    _time = time
    _shouldPlay = shouldPlay
    if (timer) {
      BackgroundTimer.clearTimeout(timer)
      timer = null
    }
    if (isDelayRun) {
      if (delayTimer) {
        BackgroundTimer.clearTimeout(delayTimer)
        delayTimer = null
      }
      timer = BackgroundTimer.setTimeout(() => {
        timer = null
        let musicInfo = _musicInfo
        let url = _url
        let time = _time
        const shouldPlay = _shouldPlay
        _musicInfo = null
        _url = ''
        _time = 0
        _shouldPlay = undefined
        isDelayRun = false
        fn(musicInfo!, url, time, shouldPlay)
      }, delay)
    } else {
      isDelayRun = true
      fn(musicInfo, url, time, shouldPlay)
      delayTimer = BackgroundTimer.setTimeout(() => {
        delayTimer = null
        isDelayRun = false
      }, 500)
    }
  }
})((musicInfo, url, time, shouldPlay) => {
  handlePlayMusic(musicInfo, url, time, shouldPlay)
})

export const setResource = (
  musicInfo: LX.Player.PlayMusic,
  url: string,
  duration?: number,
  shouldPlay?: () => boolean
) => {
  playMusic(musicInfo, url, duration ?? 0, shouldPlay)
}

export const setPlay = async () => TrackPlayer.play()
export const getPosition = async () => TrackPlayer.getPosition()
export const getDuration = async () => TrackPlayer.getDuration()
export const setStop = async () => {
  await TrackPlayer.stop()
}
export const setLoop = async (loop: boolean) =>
  TrackPlayer.setRepeatMode(loop ? RepeatMode.Off : RepeatMode.Track)

export const setPause = async () => TrackPlayer.pause()
export const setCurrentTime = async (time: number) => TrackPlayer.seekTo(time)
export const setVolume = async (num: number) => {
  if (num > 0) {
    const { isCastActive } =
      require('@/core/xiaomusic/xiaoaiCast') as typeof import('@/core/xiaomusic/xiaoaiCast')
    if (isCastActive()) {
      await TrackPlayer.setVolume(0)
      return
    }
  }
  await TrackPlayer.setVolume(num)
}
export const setVolumeRaw = async (num: number) => TrackPlayer.setVolume(num)
export const setPlaybackRate = async (num: number) => TrackPlayer.setRate(num)
export const updateNowPlayingTitles = async (
  duration: number,
  title: string,
  artist: string,
  album: string
) => {
  return TrackPlayer.updateNowPlayingTitles(isTempId() ? 0 : duration, title, artist, album)
}

export const resetPlay = async () => Promise.all([setPause(), setCurrentTime(0)])

export const isCached = async (url: string) => TrackPlayer.isCached(url)
export const getCacheSize = async () => TrackPlayer.getCacheSize()
export const clearCache = async () => TrackPlayer.clearCache()
export const migratePlayerCache = async () => {
  const newCachePath = privateStorageDirectoryPath + '/TrackPlayer'
  if (await existsFile(newCachePath)) return
  const oldCachePath = temporaryDirectoryPath + '/TrackPlayer'
  if (!(await existsFile(oldCachePath))) return
  let timeout: number | null = BackgroundTimer.setTimeout(() => {
    timeout = null
    toast(global.i18n.t('player_cache_migrating'), 'long')
  }, 2_000)
  await moveFile(oldCachePath, newCachePath).finally(() => {
    if (timeout) BackgroundTimer.clearTimeout(timeout)
  })
}

export const destroy = async () => {
  if (global.lx.playerStatus.isIniting || !global.lx.playerStatus.isInitialized) return
  await TrackPlayer.destroy()
  global.lx.playerStatus.isInitialized = false
}

type PlayStatus = 'None' | 'Ready' | 'Playing' | 'Paused' | 'Stopped' | 'Buffering' | 'Connecting'

export const onStateChange = (listener: (state: PlayStatus) => void) => {
  const sub = TrackPlayer.addEventListener(Event.PlaybackState, (state) => {
    let _state: PlayStatus
    switch (state) {
      case State.Ready:
        _state = 'Ready'
        break
      case State.Playing:
        _state = 'Playing'
        break
      case State.Paused:
        _state = 'Paused'
        break
      case State.Stopped:
        _state = 'Stopped'
        break
      case State.Buffering:
        _state = 'Buffering'
        break
      case State.Connecting:
        _state = 'Connecting'
        break
      case State.None:
      default:
        _state = 'None'
        break
    }
    listener(_state)
  })

  return () => {
    sub.remove()
  }
}

/**
 * Subscription player state chuange event
 * @param options state change event
 * @returns remove event function
 */

export const updateOptions = async (
  isLyricEnabled = settingState.setting['desktopLyric.enable']
) => {
  // Button slot mapping:
  // Position 1: Rewind         → LRC lyrics toggle (custom icon)
  // Position 2: SkipToPrevious → Previous track (standard)
  // Position 3: Play/Pause     → Play/Pause
  // Position 4: SkipToNext     → Next track (standard)
  // Stop is not shown in notification, but handles swipe-to-dismiss → exit app
  return TrackPlayer.updateOptions({
    stopWithApp: true,

    capabilities: [
      Capability.Play,
      Capability.Pause,
      Capability.Stop,
      Capability.SeekTo,
      Capability.SkipToPrevious,
      Capability.SkipToNext,
      Capability.JumpBackward,
    ],

    notificationCapabilities: [
      Capability.JumpBackward,
      Capability.SkipToPrevious,
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],

    compactCapabilities: [
      Capability.SkipToPrevious,
      Capability.Play,
      Capability.Pause,
      Capability.SkipToNext,
    ],

    // LRC toggle icon on Rewind slot
    // @ts-expect-error - using native drawable resource name
    rewindIcon: { uri: isLyricEnabled ? 'ic_lyric_on' : 'ic_lyric_off' },
  })
}

export { updateMetaData, initTrackInfo } from './playList'
