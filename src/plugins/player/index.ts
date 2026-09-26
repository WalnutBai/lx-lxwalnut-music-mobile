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
  // [缓存追踪#1] 缓存功能总开关状态：maxCacheSize>0 即开启 SimpleCache（filesDir/TrackPlayer/），
  // 对所有在线 HTTP 直链边播边缓存；为 0 则完全不缓存
  console.log(`[缓存追踪#1] 播放器缓存配置: cacheSize=${cacheSize}MB(${cacheSize > 0 ? '缓存开启' : '缓存关闭'}) maxBuffer=60s`)
  await updateOptions()
  await setVolume(volume)
  await setPlaybackRate(playRate)
  // 不在初始化阶段套用均衡器/音效配置：此时尚未播放、音频会话 id 为 0，
  // applySaved* 内部会因 sid<=0 直接早退，调用等同空操作，且旧设备在模块未就绪时会崩。
  // 已保存配置的恢复统一放在「播放开始/恢复」时由下方 onStateChange 处理。
  // 播放开始/恢复时自动挂接并套用已保存的均衡器/音效配置（需绑定有效音频会话；
  // 内部已做 enabled 判断，用户未启用时直接早退，不会触发任何音效）
  onStateChange((state) => {
    if (state === 'Playing' || state === 'Paused') {
      safeApply(() => applySavedEq())
      safeApply(() => applySavedAudioFx())
    }
  })
}

/**
 * 安全套用音频效果（均衡器/音效）。
 * ⚠️ 必须传 thunk（延迟调用），不可直接传 `safeApply(applySavedAudioFx)`：
 * Metro 用 transform-modules-commonjs 编译后，具名导入会被改写成 `_audioFx.applySavedAudioFx`，
 * 属性访问发生在「把参数传给 safeApply 之前」。一旦 `_audioFx` 因 release 包 inlineRequires 的
 * 循环依赖解析为 undefined，参数求值那一行就抛「Cannot read property 'applySavedAudioFx' of undefined」，
 * 且位于 safeApply 之外，typeof 检查根本来不及执行 → 播放器初始化被中断（表现为部分设备「有动效没声音」/崩）。
 * 改成 `safeApply(() => applySavedAudioFx())` 后，属性访问落到本函数内部的 try/catch 里，可被吞掉。
 */
const safeApply = (fn: (() => void) | undefined) => {
  if (typeof fn !== 'function') {
    console.warn('[Player] 套用音频效果跳过：模块未就绪')
    return
  }
  try {
    void fn()
  } catch (e) {
    console.error('[Player] 套用音频效果失败（已忽略，不影响播放器初始化）:', e instanceof Error ? e.message : e)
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
