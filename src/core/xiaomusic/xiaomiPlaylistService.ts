import {
  getXiaomiPlaybackProgress,
  pushMusicToXiaomiSpeaker,
  seekXiaomiSpeaker,
} from '@/core/xiaomusic/push'
import { acquireXiaoaiWakelock, releaseXiaoaiWakelock } from '@/utils/nativeModules/utils'
import { log } from '@/utils/log'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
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

// ── 自动连播：基于「歌曲时长」的定时器 ─────────────────────
// 参考原项目 xiaomusic（device_player.py 的 set_next_music_timeout / _playmusic）：
// 音箱是远程设备、没有「播放结束」回调，原项目做法是「推歌时已知每首歌时长 → 起一个
// 时长定时器，到点就自动连播下一首」。它【完全不轮询音箱播放状态】，因此也不依赖
// 音箱回传进度（OH2P 等机型回传不准也能稳稳切歌）。
// 这里照搬该思路：pushSong 成功后用 musicInfo.interval 算出时长，起定时器到点播下一首。
let advanceTimer: any = null
let advanceTimerTarget: number | null = null
const PUSH_FAIL_GAP_SEC = 1 // 推送失败后隔 1 秒再试下一首，避免死链卡死
const MAX_AUTO_ADVANCE_RETRIES = 3
let autoAdvanceRetryCount = 0

// 自动连播缓冲秒数：从设置读取（common.xiaomi_advance_buffer，默认 2 秒，用户可自定义）。
// 当前曲时长结束后再额外等待缓冲秒数，吸收网络/解码延迟，避免切歌过早截断。
function getAdvanceBufferSec(): number {
  const raw = settingState.setting['common.xiaomi_advance_buffer']
  const n = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isFinite(n) || n < 0) return 2
  return Math.min(n, 60)
}

/** 把秒数格式化为 mm:ss 便于日志阅读。 */
function formatMMSS(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

// ── 随机模式：状态保持洗牌（照搬原项目 update_playlist 的 Pin-to-Top 思路）──
// 随机模式只洗一次牌、按顺序播，一轮播完再整列重洗并把当前曲钉到队首，
// 避免反复洗牌导致歌曲重复/漏播，且上一首/下一首在洗牌序列里自然可回退。
let randomOrder: number[] = [] // 洗牌后的 playlist 索引序列
let randomPos = -1 // 当前曲在 randomOrder 中的位置

/** 把音乐时长字段（"02:30" 或 "150" 或 150）解析为秒，无法解析返回 0。 */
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

/**
 * 解码 HTML 实体（如 `&#10047;`、`&amp;`），顺序：命名实体 → 数字实体 → 16 进制实体。
 */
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
  log.info(`[歌单服务] 切换播放模式: ${currentPlayMode}`)
  settingActions.updateSetting({ 'common.xiaomi_play_mode': currentPlayMode })
  ensureRandomOrder() // 切入随机时重建洗牌序列
  notifyUpdate()
  return currentPlayMode
}

export function setPlayMode(mode: PlayMode) {
  currentPlayMode = mode
  settingActions.updateSetting({ 'common.xiaomi_play_mode': mode })
  ensureRandomOrder()
  notifyUpdate()
}

/**
 * 从设置中恢复播放模式。应在 App 启动、设置加载完成后调用一次。
 */
export function initPlayMode() {
  const saved = settingState.setting['common.xiaomi_play_mode']
  if (saved && ['listLoop', 'singleLoop', 'random'].includes(saved)) {
    currentPlayMode = saved
    log.info(`[歌单服务] 恢复播放模式: ${currentPlayMode}`)
  }
}

export function getCurrent(): CurrentInfo | null {
  if (currentIndex >= 0 && currentIndex < playlist.length) {
    const item = playlist[currentIndex]
    return { song: item, index: currentIndex, total: playlist.length, name: listName }
  }
  return null
}

/**
 * 记录直接推送的歌曲（非歌单模式），供"正在播放"显示用。
 * 歌单保持不变，仅更新卡片显示。
 */
export function setDirectSong(music: LX.Music.MusicInfo) {
  clearAdvanceTimer()
  lastDirectSong = toSongItem(music)
  log.info(`[歌单服务] setDirectSong: ${music.name}`)
  const sec = parseInterval((music as any).interval)
  if (
    settingState.setting['common.xiaomi_auto_advance'] !== false &&
    playlist.length > 0 &&
    sec > 0
  ) {
    scheduleNextAfter(sec)
    log.info(`[歌单服务] 点歌重置连播定时: ${sec}s (${formatMMSS(sec)}) 后自动切回歌单下一首`)
  }
  notifyUpdate()
}

/** 获取当前显示用的歌曲信息（直接推送 → 歌单）。 */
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

/**
 * 构建随机播放的洗牌序列：洗乱所有索引，若 pinIndex 合法则把当前曲钉到队首
 * （对应原项目 update_playlist 的 Pin-to-Top，使下一首判定稳定、不跳变）。
 */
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

/**
 * 进入随机模式 / 歌单变动时（重新）生成洗牌序列。非随机模式直接跳过。
 */
function ensureRandomOrder() {
  if (currentPlayMode !== 'random') return
  randomOrder = buildRandomOrder(currentIndex)
  randomPos = currentIndex >= 0 ? randomOrder.indexOf(currentIndex) : -1
  log.info(`[歌单服务] 重建随机洗牌序列（${randomOrder.length} 首，当前位置=${randomPos}）`)
}

async function pushSong(index: number) {
  lastDirectSong = null
  if (index < 0 || index >= playlist.length) {
    log.warn('[歌单服务] 索引越界:', index)
    throw new Error('索引越界')
  }
  currentIndex = index
  if (currentPlayMode === 'random') randomPos = randomOrder.indexOf(index)
  const item = playlist[index]
  const rawInterval = (item.musicInfo as any).interval
  const sec = parseInterval(rawInterval)
  log.info(`[歌单服务] 推送第 ${index + 1}/${playlist.length} 首: ${item.source} - ${item.name}`)
  // 诊断日志：确认能否正确读出当前歌曲时长（决定自动连播定时器是否启动）
  log.info(
    `[歌单服务] 当前歌曲时长解析: raw=${JSON.stringify(rawInterval)} → ${sec}s (${formatMMSS(sec)})`
  )
  await pushMusicToXiaomiSpeaker(item.musicInfo)

  // 自动连播：用已知歌曲时长起定时器（对齐原项目 set_next_music_timeout）
  if (settingState.setting['common.xiaomi_auto_advance'] !== false && sec > 0) {
    scheduleNextAfter(sec)
  } else {
    clearAdvanceTimer()
    if (settingState.setting['common.xiaomi_auto_advance'] === false) {
      log.info('[歌单服务] 自动连播开关已关闭，不排程下一首')
    } else if (sec <= 0) {
      log.warn('[歌单服务] 无法获取时长，自动连播定时器未启动（需手动切歌）')
    }
  }
  notifyUpdate()
}

/** 判断某首歌是否来自哔哩哔哩（音箱无法解码其 DASH .m4s 分片，推送必失败，需从队列剔除）。 */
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
  if (!list.length) throw new Error('歌单为空')
  const items = list.map(toSongItem)
  // 过滤哔哩哔哩：音箱无法解码其 DASH .m4s 分片，推送必失败，直接从队列剔除。
  // 同时记录原索引→过滤后索引的映射，用于重映射起始播放位置。
  const filtered: SongItem[] = []
  const origToFiltered: number[] = [] // 长度 = 原列表，值为过滤后索引（被剔除则为 -1）
  items.forEach((item, i) => {
    if (isBilibili(item.musicInfo)) {
      origToFiltered[i] = -1
    } else {
      origToFiltered[i] = filtered.length
      filtered.push(item)
    }
  })
  const filteredCount = items.length - filtered.length
  if (!filtered.length) {
    throw new Error('歌单里没有可播放的歌曲（哔哩哔哩暂不支持推送到音箱）')
  }
  playlist = filtered
  const decodedName = decodeHtmlEntities(name)
  listName = decodedName
  currentIndex = -1
  ensureRandomOrder() // 重建洗牌序列（当前位置=-1，从第一首开始）
  log.info(
    `[歌单服务] 推送歌单: ${decodedName || '未命名'} (${filtered.length} 首，已过滤 ${filteredCount} 首哔哩哔哩) 起始: ${startIndex + 1}`
  )

  // 重映射起始索引：用户点的那首若是哔哩哔哩（已被过滤），顺移到其后第一首可播歌曲。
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
      log.warn(`[歌单服务] ⏭️ 第 ${i + 1} 首推送失败 (${err?.message})，300ms 后试下一首`)
    }
  }
  for (let i = 0; i < startFiltered; i++) {
    await new Promise((r) => setTimeout(r, 300))
    try {
      await pushSong(i)
      return decodedName
    } catch (err: any) {
      log.warn(`[歌单服务] ⏭️ 第 ${i + 1} 首推送失败 (${err?.message})，300ms 后试下一首`)
    }
  }
  throw new Error('歌单所有歌曲均无法获取音频')
}

export async function playIndex(index: number) {
  if (!playlist.length) throw new Error('没有活跃歌单')
  ensureRandomOrder()
  await pushSong(index)
}

export async function playNext(isAutoToggle = false) {
  lastDirectSong = null
  if (!playlist.length) throw new Error('没有活跃歌单')

  if (currentPlayMode === 'singleLoop' && isAutoToggle) {
    // 单曲循环 + 自动连播：重播当前曲（定时器会在 pushSong 内重新排程）
    // 用户手动说「下一首」（isAutoToggle=false）则照常切歌，避免被单曲循环锁死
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
      // 一轮播完：整列重洗、当前曲钉到队首，下一首取索引 1（对齐原项目 get_music 的 force_reshuffle）
      randomOrder = buildRandomOrder(currentIndex)
      randomPos = 0
      nextIndex = randomOrder[1] ?? randomOrder[0]
    }
  } else {
    // listLoop：顺序前进，到末尾回 0
    if (currentIndex < playlist.length - 1) nextIndex = currentIndex + 1
    else nextIndex = 0
  }

  await pushSong(nextIndex)
}

export async function playPrev() {
  lastDirectSong = null
  if (!playlist.length) throw new Error('没有活跃歌单')

  // 上一首只有用户手动触发（无自动连播路径）：即使单曲循环也切到上一首，与主播放器行为一致

  let prevIndex: number
  if (currentPlayMode === 'random') {
    if (randomOrder.length <= 1) {
      prevIndex = randomOrder[0] ?? 0
    } else if (randomPos > 0) {
      prevIndex = randomOrder[randomPos - 1]
    } else {
      prevIndex = randomOrder[randomOrder.length - 1] // 回到洗牌序列队尾
    }
  } else {
    // listLoop：顺序后退，到开头回队尾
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
  log.info('[歌单服务] 歌单已清空')
}

// ── 自动连播定时器（替代原轮询监控器，对齐原项目 xiaomusic）─────────────────
function clearAdvanceTimer() {
  if (advanceTimer != null) {
    BackgroundTimer.clearTimeout(advanceTimer)
    advanceTimer = null
  }
  advanceTimerTarget = null
  // 释放自动连播持有的 wakelock（与轮询各自持有一份，引用计数归零才真正释放）
  try {
    releaseXiaoaiWakelock()
  } catch {
    /* 原生未实现时忽略 */
  }
}

/** 排程「曲目时长 + 缓冲」后自动连播下一首。 */
function scheduleNextAfter(sec: number) {
  autoAdvanceRetryCount = 0
  clearAdvanceTimer()
  // 锁屏保活：排程期间持有 wakelock，保证定时器到点能真正唤醒并完成推歌
  try {
    acquireXiaoaiWakelock()
  } catch {
    /* 原生未实现时忽略 */
  }
  const buffer = getAdvanceBufferSec()
  const delayMs = Math.max(0.5, sec + buffer) * 1000
  advanceTimerTarget = Date.now() + delayMs
  // 计算定时器触发的墙钟时间，打印「哪一分哪一秒」播放下一首
  const target = new Date(advanceTimerTarget)
  const hh = String(target.getHours()).padStart(2, '0')
  const mm = String(target.getMinutes()).padStart(2, '0')
  const ss = String(target.getSeconds()).padStart(2, '0')
  advanceTimer = BackgroundTimer.setTimeout(() => {
    advanceTimer = null
    advanceTimerTarget = null
    void autoAdvance()
  }, delayMs)
  log.info(
    `[歌单服务] 已排程下一首：曲目 ${sec}s + 缓冲 ${buffer}s = ${formatMMSS(sec + buffer)} 后，预计 ${hh}:${mm}:${ss} 自动连播`
  )
}

/** 定时器到点：自动连播下一首；连续失败最多重试三次。 */
async function autoAdvance() {
  if (!playlist.length || currentIndex < 0) return
  if (settingState.setting['common.xiaomi_auto_advance'] === false) {
    clearAdvanceTimer()
    return
  }
  log.info('[歌单服务] 定时到点，自动连播下一首')
  try {
    await playNext(true)
  } catch (error: unknown) {
    clearAdvanceTimer()
    if (autoAdvanceRetryCount >= MAX_AUTO_ADVANCE_RETRIES) {
      log.warn(`[歌单服务] 自动连播连续失败，已重试 ${MAX_AUTO_ADVANCE_RETRIES} 次，停止重试`)
      return
    }
    autoAdvanceRetryCount++
    const message = error instanceof Error ? error.message : String(error)
    log.warn(
      `[歌单服务] 自动连播失败，${PUSH_FAIL_GAP_SEC}s 后进行第 ${autoAdvanceRetryCount}/${MAX_AUTO_ADVANCE_RETRIES} 次重试:`,
      message
    )
    advanceTimer = BackgroundTimer.setTimeout(() => {
      advanceTimer = null
      void autoAdvance()
    }, PUSH_FAIL_GAP_SEC * 1000)
  }
}

/**
 * 暂停自动连播定时器：完全清除定时器，不做任何保存。
 */
export function pauseAdvanceTimer(): void {
  clearAdvanceTimer()
  autoAdvanceRetryCount = 0
  log.info('[歌单服务] ⏸️ 暂停连播定时 — 定时器已完全清除')
}

/** 按当前真实进度恢复自动连播定时器。 */
export function resumeAdvanceTimer() {
  if (
    settingState.setting['common.xiaomi_auto_advance'] === false ||
    !playlist.length ||
    currentIndex < 0
  ) {
    log.info('[歌单服务] ▶️ 恢复连播定时 — 跳过（自动连播已关闭或无歌单）')
    return
  }
  const musicInfo = playlist[currentIndex].musicInfo
  const duration = parseInterval('interval' in musicInfo ? musicInfo.interval : undefined)
  const remaining = Math.max(0.5, duration - getXiaomiPlaybackProgress().position)
  if (duration > 0) {
    scheduleNextAfter(remaining)
    log.info(`[歌单服务] ▶️ 恢复连播定时 — 剩余 ${remaining}s 后切歌`)
  }
}

export async function seekCurrent(position: number): Promise<void> {
  const wasPlaying = getXiaomiPlaybackProgress().isPlaying
  await seekXiaomiSpeaker(position)
  clearAdvanceTimer()
  if (wasPlaying) resumeAdvanceTimer()
  notifyUpdate()
}

/** 获取当前活跃歌单的歌曲列表。 */
export function getPlaylistSongs(): SongItem[] {
  return playlist
}

/** 获取当前活跃歌单名。 */
export function getPlaylistName(): string {
  return listName
}

/** 获取当前歌单歌曲，从 currentIndex 开始轮转（当前歌排第一）。 */
export function getSongsFromCurrent(): SongItem[] {
  if (!playlist.length || currentIndex < 0) return []
  return [...playlist.slice(currentIndex), ...playlist.slice(0, currentIndex)]
}

/**
 * 静默加载歌单（不推送第一首）并立即激活队列（currentIndex=0，UI 立即可见）。
 * 用户随后说「第X首」/「下一首」等，由 playIndex/playNext 等推送到音箱。
 */
export async function loadPlaylistSilent(list: LX.Music.MusicInfo[], name = '') {
  if (!list.length) throw new Error('歌单为空')
  const filtered = list.map(toSongItem).filter((item) => !isBilibili(item.musicInfo))
  if (!filtered.length) {
    log.warn('[歌单服务] ✋ 歌单全部为哔哩哔哩，无可加载歌曲')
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
  const filteredCount = list.length - filtered.length
  log.info(
    `[歌单服务] 静默加载歌单: ${listName || '未命名'} (${filtered.length} 首，已过滤 ${filteredCount} 首哔哩哔哩)`
  )
}
