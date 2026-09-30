import { AppState } from 'react-native'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import {
  addPlayStatsItem,
  flushPlayStats,
  loadPlayStats,
  markPlayStatsDirty,
} from '@/core/player/playStatsStore'

/**
 * 听歌统计采集器
 * 挂接在播放进度循环上（复用 playProgress 的 200ms tick），不另起定时器。
 * 核心规则：
 * - 阈值秒数（默认 5s，可在「统计-配置」中自定义）以上才算一次有效播放
 * - 单帧增量钳位 0~5000ms，防休眠/卡顿一次性灌入巨量时长
 * - 计次后原地累加 playTime，5s 防抖落盘（由 store 负责）
 * 播放模式：source === 'local' → local，否则 online（两者都走播放器进度循环，可精确计时）。
 * Web / 小爱协同仅传 URL，无法精确计时，由 recordExternalPlay 在播放启动时按歌曲时长估算计入。
 */

const MAX_FRAME_DELTA_MS = 5000

const MODE_ENABLE_KEY: Record<LX.Player.PlayMode, keyof LX.AppSetting> = {
  online: 'playStats.enableOnline',
  local: 'playStats.enableLocal',
  web: 'playStats.enableWeb',
  xiaoai: 'playStats.enableXiaoai',
}

const resolveMode = (musicInfo: { source: string }): LX.Player.PlayMode => {
  return musicInfo.source === 'local' ? 'local' : 'online'
}

const modeEnabled = (mode: LX.Player.PlayMode): boolean => {
  return !!settingState.setting[MODE_ENABLE_KEY[mode]]
}

/** 当前阈值秒数 → 毫秒；每次开始播放读取一次，保证配置热更新生效 */
const getThresholdMs = (): number => {
  const sec = Number(settingState.setting['playStats.minListenSeconds'])
  return (isNaN(sec) ? 5 : Math.max(sec, 1)) * 1000
}

let currentMusicInfo: LX.Music.MusicInfo | null = null
let recordedItem: LX.Player.PlayStatsItem | null = null
let isRecorded = false
let accumulatedMs = 0
let lastTickMs = 0
let isPlaying = false
let thresholdMs = getThresholdMs()
let currentMode: LX.Player.PlayMode = 'online'

const statsFingerprint = (musicInfo: LX.Music.MusicInfo) => {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const album = 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : ''
  return `${norm(musicInfo.name)}|${norm(musicInfo.singer)}|${norm(album)}`
}

const finalizeSession = () => {
  if (recordedItem) markPlayStatsDirty()
  recordedItem = null
  currentMusicInfo = null
  currentMode = 'online'
  isRecorded = false
  accumulatedMs = 0
  lastTickMs = 0
}

const handleMusicToggled = () => {
  finalizeSession()
  const musicInfoRaw = playerState.playMusicInfo.musicInfo
  if (!musicInfoRaw) return
  const musicInfo = 'progress' in musicInfoRaw ? musicInfoRaw.metadata.musicInfo : musicInfoRaw
  // 真值日志：播放器真正切歌的瞬间打印实际起播的歌曲与当前播放模式，
  // 用于对账「统计页点击的歌」vs「实际播放的歌」（失败策略跳歌/随机模式都会在这里显形）
  console.log(
    '[PlayStats][actualStart]',
    JSON.stringify({
      name: musicInfo?.name,
      singer: musicInfo?.singer,
      source: musicInfo?.source,
      id: musicInfo?.id,
      playMode: settingState.setting['player.togglePlayMethod'],
      listId: playerState.playInfo.playerListId,
    })
  )
  if (isOneDriveMusicInfo(musicInfo)) return
  currentMusicInfo = musicInfo
  currentMode = resolveMode(musicInfo)
  thresholdMs = getThresholdMs()
}

const handlePlayStateChanged = (state: boolean) => {
  isPlaying = state
  if (!state && recordedItem) {
    markPlayStatsDirty()
    void flushPlayStats()
  }
}

const handlePlayProgressChanged = () => {
  if (!isPlaying || !currentMusicInfo) return
  if (!modeEnabled(currentMode)) return
  const now = Date.now()
  if (lastTickMs === 0) {
    lastTickMs = now
    return
  }
  const delta = now - lastTickMs
  lastTickMs = now
  if (delta <= 0 || delta > MAX_FRAME_DELTA_MS) return
  accumulatedMs += delta

  if (!isRecorded && accumulatedMs >= thresholdMs) {
    isRecorded = true
    const playedAt = Date.now()
    const item: LX.Player.PlayStatsItem = {
      id: `${currentMusicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
      musicId: currentMusicInfo.id,
      source: currentMusicInfo.source,
      mode: currentMode,
      playedAt,
      playTime: Math.floor(accumulatedMs / 1000),
      maxTime: Math.floor(playerState.progress.maxPlayTime || 0),
      quality: playerState.playQuality ?? null,
      name: currentMusicInfo.name,
      singer: currentMusicInfo.singer,
      album: 'meta' in currentMusicInfo && currentMusicInfo.meta ? (currentMusicInfo.meta.albumName ?? '') : '',
      fingerprint: statsFingerprint(currentMusicInfo),
      musicInfo: currentMusicInfo,
    }
    recordedItem = addPlayStatsItem(item)
  } else if (isRecorded && recordedItem) {
    recordedItem.playTime = Math.floor(accumulatedMs / 1000)
    markPlayStatsDirty()
  }
}

export default async () => {
  await loadPlayStats()

  global.app_event.on('musicToggled', handleMusicToggled)
  global.state_event.on('playStateChanged', handlePlayStateChanged)
  global.state_event.on('playProgressChanged', handlePlayProgressChanged)

  AppState.addEventListener('change', (next) => {
    if (next === 'background' && recordedItem) {
      markPlayStatsDirty()
      void flushPlayStats()
    }
  })
}

/**
 * Web / 小爱协同播放启动时调用：启动即计 1 次，playTime 用歌曲时长估算。
 * 因为只传 URL 无法获知实际收听时长，这里按「播放已启动」记录次数并给一个估算时长。
 * 各模式是否统计由「统计-配置」中的开关控制。
 */
export const recordExternalPlay = async (
  musicInfo: LX.Music.MusicInfo,
  mode: LX.Player.PlayMode,
  estimatedSeconds?: number
) => {
  await loadPlayStats()
  if (!mode || !modeEnabled(mode)) return
  const playedAt = Date.now()
  const playSeconds = Math.max(1, Math.floor(estimatedSeconds ?? 0))
  const item: LX.Player.PlayStatsItem = {
    id: `${musicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
    musicId: musicInfo.id,
    source: musicInfo.source,
    mode,
    playedAt,
    playTime: playSeconds,
    maxTime: playSeconds,
    quality: playerState.playQuality ?? null,
    name: musicInfo.name,
    singer: musicInfo.singer,
    album: 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : '',
    fingerprint: statsFingerprint(musicInfo),
    musicInfo,
  }
  addPlayStatsItem(item)
}
