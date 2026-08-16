import TrackPlayer from 'react-native-track-player'
import { updateOptions, setVolume, setPlaybackRate, migratePlayerCache, onStateChange } from './utils'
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
    // maxBuffer 单位：秒。原为 1000（ExoPlayer 最大缓冲 1,000,000ms），
    // 播放大文件（如 165MB 母带）时 126s 缓冲 ≈ 80MB 内存，易触发 OOM（OkHttp HTTP/2 Segment OOM）。
    // 调低到 60s：缓冲内存约为原来的 1/2~1/16，仍足够抗网络抖动（ExoPlayer 默认 maxBuffer 即 50s）。
    maxBuffer: 60,
    waitForBuffer: true,
    handleAudioFocus: isHandleAudioFocus,
    audioOffload: false,
    autoUpdateMetadata: false,
  })
  global.lx.playerStatus.isInitialized = true
  global.lx.playerStatus.isIniting = false
  await updateOptions()
  await setVolume(volume)
  await setPlaybackRate(playRate)
  // 播放器音频会话已建立，重应用已保存的均衡器/音效配置。
  // 用 safeApply 包裹：即便音频效果模块因极端情况（如模块未就绪）不可用，
  // 也绝不允许其抛出异常中断播放器初始化，避免「Init Failed」。
  safeApply(applySavedEq)
  safeApply(applySavedAudioFx)
  // 播放开始/恢复时自动挂接并套用已保存的均衡器/音效配置（需绑定有效音频会话）
  onStateChange((state) => {
    if (state === 'Playing' || state === 'Paused') {
      safeApply(applySavedEq)
      safeApply(applySavedAudioFx)
    }
  })
}

/**
 * 安全套用音频效果（均衡器/音效）。
 * 防御性包裹：音频效果模块偶发因模块加载顺序（release 构建 inlineRequires 下的循环依赖）
 * 解析为 undefined，直接调用会抛「Cannot read property 'X' of undefined」并中断初始化。
 * 这里吞掉此类异常，保证播放器核心功能不受音频效果模块影响。
 */
const safeApply = (fn: (() => void) | undefined) => {
  if (typeof fn !== 'function') {
    console.warn('[Player] 套用音频效果跳过：模块未就绪')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error('[Player] 套用音频效果失败（已忽略，不影响播放器初始化）:', e)
  }
}

const isInitialized = () => global.lx.playerStatus.isInitialized

export { initial, isInitialized, setVolume, setPlaybackRate }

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
