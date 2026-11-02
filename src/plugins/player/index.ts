import TrackPlayer from 'react-native-track-player'
import {
  updateOptions,
  setVolume,
  setVolumeRaw,
  setPlaybackRate,
  migratePlayerCache,
  onStateChange,
} from './utils'
import { applySavedEq } from '@/utils/equalizer'
import { applySavedAudioFx } from '@/utils/audioFx'

const initial = async ({
  volume,
  playRate,
  cacheSize,
  isHandleAudioFocus,
}: {
  volume: number
  playRate: number
  cacheSize: number
  isHandleAudioFocus: boolean
}) => {
  if (global.lx.playerStatus.isIniting || global.lx.playerStatus.isInitialized) return
  global.lx.playerStatus.isIniting = true
  await migratePlayerCache()
  await TrackPlayer.setupPlayer({
    maxCacheSize: cacheSize * 1024,
    maxBuffer: 60,
    waitForBuffer: true,
    handleAudioFocus: isHandleAudioFocus,
    audioOffload: false,
    autoUpdateMetadata: false,
  })
  global.lx.playerStatus.isInitialized = true
  global.lx.playerStatus.isIniting = false
  console.log(
    `[缓存追踪#1] 播放器缓存配置: cacheSize=${cacheSize}MB(${cacheSize > 0 ? '缓存开启' : '缓存关闭'}) maxBuffer=60s`
  )
  await updateOptions()
  await setVolume(volume)
  await setPlaybackRate(playRate)
  onStateChange((state) => {
    if (state === 'Playing' || state === 'Paused') {
      safeApply(() => applySavedEq())
      safeApply(() => applySavedAudioFx())
    }
  })
}

const safeApply = (fn: (() => void) | undefined) => {
  if (typeof fn !== 'function') {
    console.warn('[Player] 套用音频效果跳过：模块未就绪')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error(
      '[Player] 套用音频效果失败（已忽略，不影响播放器初始化）:',
      e instanceof Error ? e.message : e
    )
  }
}

const isInitialized = () => global.lx.playerStatus.isInitialized

export { initial, isInitialized, setVolume, setVolumeRaw, setPlaybackRate }

export {
  setResource,
  setPause,
  setPlay,
  setCurrentTime,
  getDuration,
  setStop,
  resetPlay,
  getPosition,
  updateMetaData,
  onStateChange,
  isEmpty,
  useBufferProgress,
  initTrackInfo,
  updateOptions,
} from './utils'
