import {
  getXiaomiPlaybackProgress,
  pushMusicToXiaomiSpeaker,
  seekXiaomiSpeaker,
} from '@/core/xiaomusic/push'
import { acquireXiaoaiWakelock, releaseXiaoaiWakelock } from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import playerState from '@/store/player/state'
import { getListMusicSync } from '@/utils/listManage'
import BackgroundTimer from 'react-native-background-timer'

export type PlayMode = 'listLoop' | 'singleLoop' | 'random'

interface SongItem {
  name: string
  singer: string
  source: string
  musicInfo: LX.Music.MusicInfo
}

interface CurrentInfo {
  song: SongItem
  index: number
  total: number
  name: string
}

let playlist: SongItem[] = []
let currentIndex = -1
let listName = ''
let currentPlayMode: PlayMode = 'listLoop'

// For direct-push (non-playlist) tracking
let lastDirectSong: SongItem | null = null

let advanceTimer: any = null
let advanceTimerTarget: number | null = null
const PUSH_FAIL_GAP_SEC = 1
const MAX_AUTO_ADVANCE_RETRIES = 3
let autoAdvanceRetryCount = 0

function getAdvanceBufferSec(): number {
  const raw = settingState.setting['common.xiaomi_advance_buffer']
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || n < 0) return 2
  return Math.min(n, 60)
}

let randomOrder: number[] = []
let randomPos = -1

let appDelegated = false
const appPlayer = () => require('@/core/player/player') as typeof import('@/core/player/player')

export function setAppDelegated(value: boolean) {
  appDelegated = value
  if (value) {
    clearAdvanceTimer()
  } else {
    autoAdvanceRetryCount = 0
  }
}

export function isAppDelegated() {
  return appDelegated
}

async function delegatePlayIndex(index: number) {
  const listId = playerState.playInfo.playerListId
  const songs = listId ? getListMusicSync(listId) : []
  if (!songs.length) throw new Error('没有活跃歌单')
  if (index < 0 || index >= songs.length) throw new Error('索引越界')
  await appPlayer().playList(listId as string, index)
}

function parseInterval(v: unknown): number {
  if (typeof v === 'number' && v > 0) return v
  if (typeof v !== 'string' || !v) return 0
  if (v.includes(':')) {
    const parts = v.split(':').map(Number)
    if (parts.some(isNaN)) return 0
    return parts.reduce((acc, n) => acc * 60 + n, 0)
  }
  const n = Number(v)
  return isNaN(n) ? 0 : n
}

// Update listeners for real-time UI sync
type UpdateListener = () => void
let _updateListeners: UpdateListener[] = []

export function addUpdateListener(fn: UpdateListener) {
  _updateListeners.push(fn)
}

export function removeUpdateListener(fn: UpdateListener) {
  _updateListeners = _updateListeners.filter((l) => l !== fn)
}

function notifyUpdate() {
  for (const fn of _updateListeners) {
    try {
      fn()
    } catch {}
  }
}

function toSongItem(music: LX.Music.MusicInfo): SongItem {
  return {
    name: music.name,
    singer: music.singer,
    source: (music as any).source || '?',
    musicInfo: music,
  }
}

function decodeHtmlEntities(s: string): string {
  if (!s) return s
  const NAMED: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  }
  return s
    .replace(/&([a-zA-Z]+);/g, (m, name) => {
      const v = NAMED[name.toLowerCase()]
      return v !== undefined ? v : m
    })
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(parseInt(code, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
}

export function getPlayMode(): PlayMode {
  return currentPlayMode
}

export function cyclePlayMode(): PlayMode {
  const modes: PlayMode[] = ['listLoop', 'singleLoop', 'random']
  const idx = (modes.indexOf(currentPlayMode) + 1) % modes.length
  currentPlayMode = modes[idx]
  settingActions.updateSetting({ 'common.xiaomi_play_mode': currentPlayMode })
  ensureRandomOrder()
  notifyUpdate()
  return currentPlayMode
}

export function setPlayMode(mode: PlayMode) {
  currentPlayMode = mode
  settingActions.updateSetting({ 'common.xiaomi_play_mode': mode })
  ensureRandomOrder()
  notifyUpdate()
}

export function initPlayMode() {
  const saved = settingState.setting['common.xiaomi_play_mode']
  if (saved && ['listLoop', 'singleLoop', 'random'].includes(saved)) {
    currentPlayMode = saved
  }
}

export function getCurrent(): CurrentInfo | null {
  if (currentIndex >= 0 && currentIndex < playlist.length) {
    const item = playlist[currentIndex]
    return { song: item, index: currentIndex, total: playlist.length, name: listName }
  }
  return null
}

export function setDirectSong(music: LX.Music.MusicInfo) {
  clearAdvanceTimer()
  lastDirectSong = toSongItem(music)
  const sec = parseInterval((music as any).interval)
  if (
    settingState.setting['common.xiaomi_auto_advance'] !== false &&
    playlist.length > 0 &&
    sec > 0
  ) {
    scheduleNextAfter(sec)
  }
  notifyUpdate()
}

function durationText(interval: any): string {
  if (interval == null) return '--:--'
  const sec = typeof interval === 'number' ? interval : parseFloat(interval)
  if (isNaN(sec) || sec <= 0) return '--:--'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

export function getDisplaySong(): {
  name: string
  singer: string
  source: string
  pic?: string
  duration?: string
} | null {
  if (lastDirectSong) {
    const m = lastDirectSong.musicInfo as any
    return {
      name: lastDirectSong.name,
      singer: lastDirectSong.singer,
      source: lastDirectSong.source,
      pic: m.meta?.picUrl || m.img || '',
      duration: durationText(m.interval),
    }
  }
  const cur = getCurrent()
  if (cur) {
    const m = cur.song.musicInfo as any
    return {
      name: cur.song.name,
      singer: cur.song.singer,
      source: cur.song.source,
      pic: m.meta?.picUrl || m.img || '',
      duration: durationText(m.interval),
    }
  }
  return null
}

export function isPlaylistActive() {
  return playlist.length > 0 && currentIndex >= 0
}

export function isDirectSongActive(): boolean {
  return lastDirectSong !== null
}

function buildRandomOrder(pinIndex: number): number[] {
  const n = playlist.length
  const idxs = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = idxs[i]
    idxs[i] = idxs[j]
    idxs[j] = t
  }
  if (pinIndex >= 0 && pinIndex < n) {
    const p = idxs.indexOf(pinIndex)
    if (p > 0) {
      idxs.splice(p, 1)
      idxs.unshift(pinIndex)
    }
  }
  return idxs
}

function ensureRandomOrder() {
  if (currentPlayMode !== 'random') return
  randomOrder = buildRandomOrder(currentIndex)
  randomPos = currentIndex >= 0 ? randomOrder.indexOf(currentIndex) : -1
}

async function pushSong(index: number) {
  lastDirectSong = null
  if (index < 0 || index >= playlist.length) {
    log.warn(`XIAOAI play_index_out_of_range index=${index} total=${playlist.length} reason=invalid_param action=try_next`)
    throw new Error('索引越界')
  }
  currentIndex = index
  if (currentPlayMode === 'random') randomPos = randomOrder.indexOf(index)
  const item = playlist[index]
  const rawInterval = (item.musicInfo as any).interval
  const sec = parseInterval(rawInterval)
  await pushMusicToXiaomiSpeaker(item.musicInfo)

  if (settingState.setting['common.xiaomi_auto_advance'] !== false && sec > 0) {
    scheduleNextAfter(sec)
  } else {
    clearAdvanceTimer()
    if (settingState.setting['common.xiaomi_auto_advance'] === false) {
    } else if (sec <= 0) {
      log.warn(`XIAOAI advance_timer_skipped reason=parse_failed action=manual_skip`)
    }
  }
  notifyUpdate()
}

function isBilibili(music: LX.Music.MusicInfo): boolean {
  const src = (music as any).source
  if (src === 'bilibili') return true
  const id = (music as any).id
  return typeof id === 'string' && id.startsWith('bilibili_')
}

export async function pushPlaylist(
  list: LX.Music.MusicInfo[],
  name = '',
  startIndex = 0
): Promise<string> {
  if (appDelegated) {
    const xiaoaiCast = require('@/core/xiaomusic/xiaoaiCast') as typeof import('@/core/xiaomusic/xiaoaiCast')
    if (await xiaoaiCast.playSongsViaAppPlayer(list, name, startIndex)) {
      return decodeHtmlEntities(name)
    }
  }
  return pushPlaylistToSpeaker(list, name, startIndex)
}

export async function pushPlaylistToSpeaker(
  list: LX.Music.MusicInfo[],
  name = '',
  startIndex = 0
): Promise<string> {
  if (!list.length) throw new Error('歌单为空')
  const items = list.map(toSongItem)
  const filtered: SongItem[] = []
  const origToFiltered: number[] = []
  items.forEach((item, i) => {
    if (isBilibili(item.musicInfo)) {
      origToFiltered[i] = -1
    } else {
      origToFiltered[i] = filtered.length
      filtered.push(item)
    }
  })
  if (!filtered.length) {
    throw new Error('歌单里没有可播放的歌曲（哔哩哔哩暂不支持推送到音箱）')
  }
  playlist = filtered
  const decodedName = decodeHtmlEntities(name)
  listName = decodedName
  currentIndex = -1
  ensureRandomOrder()

  let startFiltered = origToFiltered[startIndex] ?? -1
  if (startFiltered < 0) {
    const cand = origToFiltered.findIndex((v, i) => i >= startIndex && v >= 0)
    startFiltered = cand >= 0 ? origToFiltered[cand] : 0
  }

  for (let i = startFiltered; i < playlist.length; i++) {
    if (i > startFiltered) await new Promise((r) => setTimeout(r, 300))
    try {
      await pushSong(i)
      return decodedName
    } catch (err: any) {
      log.warn(`XIAOAI push_failed index=${i + 1} reason=${err?.message} action=try_next`)
    }
  }
  for (let i = 0; i < startFiltered; i++) {
    await new Promise((r) => setTimeout(r, 300))
    try {
      await pushSong(i)
      return decodedName
    } catch (err: any) {
      log.warn(`XIAOAI push_failed index=${i + 1} reason=${err?.message} action=try_next`)
    }
  }
  throw new Error('歌单所有歌曲均无法获取音频')
}

export async function playIndex(index: number) {
  if (appDelegated) {
    await delegatePlayIndex(index)
    return
  }
  if (!playlist.length) throw new Error('没有活跃歌单')
  ensureRandomOrder()
  await pushSong(index)
}

export async function playNext(isAutoToggle = false) {
  if (appDelegated) {
    await appPlayer().playNext(isAutoToggle)
    return
  }
  lastDirectSong = null
  if (!playlist.length) throw new Error('没有活跃歌单')

  if (currentPlayMode === 'singleLoop' && isAutoToggle) {
    await pushSong(currentIndex >= 0 ? currentIndex : 0)
    return
  }

  let nextIndex: number
  if (currentPlayMode === 'random') {
    if (randomOrder.length <= 1) {
      nextIndex = randomOrder[0] ?? 0
    } else if (randomPos < randomOrder.length - 1) {
      nextIndex = randomOrder[randomPos + 1]
    } else {
      randomOrder = buildRandomOrder(currentIndex)
      randomPos = 0
      nextIndex = randomOrder[1] ?? randomOrder[0]
    }
  } else {
    if (currentIndex < playlist.length - 1) nextIndex = currentIndex + 1
    else nextIndex = 0
  }

  await pushSong(nextIndex)
}

export async function playPrev() {
  if (appDelegated) {
    await appPlayer().playPrev()
    return
  }
  lastDirectSong = null
  if (!playlist.length) throw new Error('没有活跃歌单')


  let prevIndex: number
  if (currentPlayMode === 'random') {
    if (randomOrder.length <= 1) {
      prevIndex = randomOrder[0] ?? 0
    } else if (randomPos > 0) {
      prevIndex = randomOrder[randomPos - 1]
    } else {
      prevIndex = randomOrder[randomOrder.length - 1]
    }
  } else {
    if (currentIndex > 0) prevIndex = currentIndex - 1
    else prevIndex = playlist.length - 1
  }

  await pushSong(prevIndex)
}

export function clearPlaylist() {
  playlist = []
  currentIndex = -1
  listName = ''
  lastDirectSong = null
  autoAdvanceRetryCount = 0
  clearAdvanceTimer()
}

function clearAdvanceTimer() {
  if (advanceTimer != null) {
    BackgroundTimer.clearTimeout(advanceTimer)
    advanceTimer = null
  }
  advanceTimerTarget = null
  try {
    releaseXiaoaiWakelock()
  } catch {
  }
}

function scheduleNextAfter(sec: number) {
  if (appDelegated) return
  autoAdvanceRetryCount = 0
  clearAdvanceTimer()
  try {
    acquireXiaoaiWakelock()
  } catch {
  }
  const buffer = getAdvanceBufferSec()
  const delayMs = Math.max(0.5, sec + buffer) * 1000
  advanceTimerTarget = Date.now() + delayMs
  advanceTimer = BackgroundTimer.setTimeout(() => {
    advanceTimer = null
    advanceTimerTarget = null
    void autoAdvance()
  }, delayMs)
}

async function autoAdvance() {
  if (!playlist.length || currentIndex < 0) return
  if (settingState.setting['common.xiaomi_auto_advance'] === false) {
    clearAdvanceTimer()
    return
  }
  try {
    await playNext(true)
  } catch (error: unknown) {
    clearAdvanceTimer()
    if (autoAdvanceRetryCount >= MAX_AUTO_ADVANCE_RETRIES) {
      log.warn(
        `XIAOAI auto_advance_failed attempt=${autoAdvanceRetryCount} maxAttempts=${MAX_AUTO_ADVANCE_RETRIES} reason=${error instanceof Error ? error.message : String(error)} action=stop_retry`
      )
      return
    }
    autoAdvanceRetryCount++
    const message = error instanceof Error ? error.message : String(error)
    log.warn(
      `XIAOAI auto_advance_retry attempt=${autoAdvanceRetryCount} maxAttempts=${MAX_AUTO_ADVANCE_RETRIES} reason=${message} action=retry`
    )
    advanceTimer = BackgroundTimer.setTimeout(() => {
      advanceTimer = null
      void autoAdvance()
    }, PUSH_FAIL_GAP_SEC * 1000)
  }
}

export function pauseAdvanceTimer(): void {
  clearAdvanceTimer()
  autoAdvanceRetryCount = 0
  log.info(`XIAOAI advance_timer_paused`)
}

export function resumeAdvanceTimer() {
  if (
    appDelegated ||
    settingState.setting['common.xiaomi_auto_advance'] === false ||
    !playlist.length ||
    currentIndex < 0
  ) {
    log.info(`XIAOAI advance_timer_resume_skipped reason=disabled`)
    return
  }
  const musicInfo = playlist[currentIndex].musicInfo
  const duration = parseInterval('interval' in musicInfo ? musicInfo.interval : undefined)
  const remaining = Math.max(0.5, duration - getXiaomiPlaybackProgress().position)
  if (duration > 0) {
    scheduleNextAfter(remaining)
  }
}

export async function seekCurrent(position: number): Promise<void> {
  const wasPlaying = getXiaomiPlaybackProgress().isPlaying
  await seekXiaomiSpeaker(position)
  clearAdvanceTimer()
  if (wasPlaying) resumeAdvanceTimer()
  notifyUpdate()
}

export function getPlaylistSongs(): SongItem[] {
  return playlist
}

export function getPlaylistName(): string {
  return listName
}

export function getSongsFromCurrent(): SongItem[] {
  if (!playlist.length || currentIndex < 0) return []
  return [...playlist.slice(currentIndex), ...playlist.slice(0, currentIndex)]
}

export async function loadPlaylistSilent(list: LX.Music.MusicInfo[], name = '') {
  if (!list.length) throw new Error('歌单为空')
  const filtered = list.map(toSongItem).filter((item) => !isBilibili(item.musicInfo))
  if (!filtered.length) {
    log.warn(`XIAOAI playlist_load_skipped reason=unsupported action=skip`)
    playlist = []
    listName = decodeHtmlEntities(name)
    currentIndex = -1
    clearAdvanceTimer()
    randomOrder = []
    randomPos = -1
    notifyUpdate()
    return
  }
  playlist = filtered
  listName = decodeHtmlEntities(name)
  currentIndex = 0
  clearAdvanceTimer()
  ensureRandomOrder()
  notifyUpdate()
}
