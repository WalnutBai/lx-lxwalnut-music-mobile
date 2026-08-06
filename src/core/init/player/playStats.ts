import { AppState } from 'react-native'
import playerState from '@/store/player/state'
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
 * 核心规则对齐 Halcyon：
 * - 20s 才算一次有效播放
 * - 单帧增量钳位 0~1500ms，防休眠/卡顿一次性灌入巨量时长
 * - 计次后原地累加 playTime，5s 防抖落盘（由 store 负责）
 */

const MIN_LISTEN_MS = 20_000
const MAX_FRAME_DELTA_MS = 1500

let currentMusicInfo: LX.Music.MusicInfo | null = null
let recordedItem: LX.Player.PlayStatsItem | null = null
let isRecorded = false
let accumulatedMs = 0
let lastTickMs = 0
let isPlaying = false

const statsFingerprint = (musicInfo: LX.Music.MusicInfo) => {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const album = 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : ''
  return `${norm(musicInfo.name)}|${norm(musicInfo.singer)}|${norm(album)}`
}

const finalizeSession = () => {
  if (recordedItem) markPlayStatsDirty()
  recordedItem = null
  currentMusicInfo = null
  isRecorded = false
  accumulatedMs = 0
  lastTickMs = 0
}

const handleMusicToggled = () => {
  finalizeSession()
  const musicInfoRaw = playerState.playMusicInfo.musicInfo
  if (!musicInfoRaw) return
  const musicInfo = 'progress' in musicInfoRaw ? musicInfoRaw.metadata.musicInfo : musicInfoRaw
  if (isOneDriveMusicInfo(musicInfo)) return
  currentMusicInfo = musicInfo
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
  const now = Date.now()
  if (lastTickMs === 0) {
    lastTickMs = now
    return
  }
  const delta = now - lastTickMs
  lastTickMs = now
  if (delta <= 0 || delta > MAX_FRAME_DELTA_MS) return
  accumulatedMs += delta

  if (!isRecorded && accumulatedMs >= MIN_LISTEN_MS) {
    isRecorded = true
    const playedAt = Date.now()
    const item: LX.Player.PlayStatsItem = {
      id: `${currentMusicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
      musicId: currentMusicInfo.id,
      source: currentMusicInfo.source,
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
