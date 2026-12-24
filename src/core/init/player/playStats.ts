import { AppState } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { getPosition } from '@/plugins/player'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import {
  addPlayStatsItem,
  flushPlayStats,
  finishPlayStatsItem,
  loadPlayStats,
  markPlayStatsDirty,
} from '@/core/player/playStatsStore'

const TICK_MS = 1000
const MAX_POSITION_DELTA_SEC = 30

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

const getThresholdMs = (): number => {
  const sec = Number(settingState.setting['playStats.minListenSeconds'])
  return (isNaN(sec) ? 5 : Math.max(sec, 1)) * 1000
}

let currentMusicInfo: LX.Music.MusicInfo | null = null
let recordedItem: LX.Player.PlayStatsItem | null = null
let isRecorded = false
let accumulatedMs = 0
let lastPositionSec = -1
let isPlaying = false
let thresholdMs = getThresholdMs()
let currentMode: LX.Player.PlayMode = 'online'
let statsTimer: number | null = null
let tickPending = false
let sessionId = 0

const statsFingerprint = (musicInfo: LX.Music.MusicInfo) => {
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
  const album = 'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : ''
  return `${norm(musicInfo.name)}|${norm(musicInfo.singer)}|${norm(album)}`
}

const finalizeSession = () => {
  if (recordedItem) finishPlayStatsItem(recordedItem)
  recordedItem = null
  currentMusicInfo = null
  currentMode = 'online'
  isRecorded = false
  accumulatedMs = 0
  lastPositionSec = -1
  sessionId++
}

const handleMusicToggled = () => {
  finalizeSession()
  const { isCastActive } =
    require('@/core/xiaomusic/xiaoaiCast') as typeof import('@/core/xiaomusic/xiaoaiCast')
  if (isCastActive()) return
  const musicInfoRaw = playerState.playMusicInfo.musicInfo
  if (!musicInfoRaw) return
  const musicInfo = 'progress' in musicInfoRaw ? musicInfoRaw.metadata.musicInfo : musicInfoRaw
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
  lastPositionSec = -1
  if (isPlaying) startStatsTimer()
}

const handlePlayStateChanged = (state: boolean) => {
  isPlaying = state
  if (state) {
    startStatsTimer()
  } else {
    stopStatsTimer()
    if (recordedItem) {
      markPlayStatsDirty(recordedItem)
      void flushPlayStats()
    }
  }
}

const handleSeek = () => {
  lastPositionSec = -1
}

const tick = async () => {
  if (!isPlaying || !currentMusicInfo || !modeEnabled(currentMode)) return
  if (tickPending) return
  tickPending = true
  const activeSession = sessionId
  try {
    const position = await getPosition()
    tickPending = false
    if (activeSession !== sessionId) return
    if (!isPlaying || !currentMusicInfo) return
    if (typeof position !== 'number' || !isFinite(position) || position < 0) return

    if (lastPositionSec < 0) {
      lastPositionSec = position
      return
    }
    const deltaSec = position - lastPositionSec
    lastPositionSec = position
    if (deltaSec <= 0 || deltaSec > MAX_POSITION_DELTA_SEC) return

    const musicInfo = currentMusicInfo
    accumulatedMs += deltaSec * 1000
    if (!isRecorded && accumulatedMs >= thresholdMs) {
      isRecorded = true
      const playedAt = Date.now()
      const item: LX.Player.PlayStatsItem = {
        id: `${musicInfo.id}_${playedAt}_${Math.random().toString(36).slice(2, 8)}`,
        musicId: musicInfo.id,
        source: musicInfo.source,
        mode: currentMode,
        playedAt,
        playTime: Math.floor(accumulatedMs / 1000),
        maxTime: Math.floor(playerState.progress.maxPlayTime || 0),
        quality: playerState.playQuality ?? null,
        name: musicInfo.name,
        singer: musicInfo.singer,
        album:
          'meta' in musicInfo && musicInfo.meta ? (musicInfo.meta.albumName ?? '') : '',
        fingerprint: statsFingerprint(musicInfo),
        musicInfo,
      }
      recordedItem = item
      const savedItem = await addPlayStatsItem(item)
      if (activeSession === sessionId) recordedItem = savedItem
      else if (savedItem) finishPlayStatsItem(savedItem)
    } else if (isRecorded && recordedItem) {
      recordedItem.playTime = Math.max(recordedItem.playTime, Math.floor(accumulatedMs / 1000))
      markPlayStatsDirty(recordedItem)
    }
  } catch {
    tickPending = false
  }
}

const startStatsTimer = () => {
  if (statsTimer != null) return
  statsTimer = BackgroundTimer.setInterval(() => {
    void tick()
  }, TICK_MS)
  void tick()
}

const stopStatsTimer = () => {
  if (statsTimer == null) return
  BackgroundTimer.clearInterval(statsTimer)
  statsTimer = null
}

export default async () => {
  await loadPlayStats()

  global.app_event.on('musicToggled', handleMusicToggled)
  global.state_event.on('playStateChanged', handlePlayStateChanged)
  global.app_event.on('setProgress', handleSeek)

  AppState.addEventListener('change', (next) => {
    if (next === 'background' && recordedItem) {
      markPlayStatsDirty(recordedItem)
      void flushPlayStats()
    }
  })
}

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
  await addPlayStatsItem(item, false)
}
