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
  try {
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
  } finally {
    global.lx.playerStatus.isIniting = false
  }
  console.log(
    `[PLAYER][cache] config cache_size=${cacheSize}MB cache_enabled=${cacheSize > 0} max_buffer=60s`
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
    console.warn('[AUDIOFX][apply] skipped reason=module_not_ready')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error(
      '[AUDIOFX][apply] failed ignored=true player_init_unaffected:',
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
