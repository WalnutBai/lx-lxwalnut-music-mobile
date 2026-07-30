import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { parseVoiceCommand, type VoiceCommand } from '@/utils/voiceCommandHandler'
import { toNewMusicInfo } from '@/utils'
import {
  fetchConversation,
  loginWithCookie,
  getHardwareByDid,
} from '@/core/xiaomusic/xiaomiCloud'
import { pushMusicToXiaomiSpeaker, stopXiaomiSpeaker, resumeXiaomiSpeaker } from '@/core/xiaomusic/push'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import musicSdk from '@/utils/musicSdk'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import listState from '@/store/list/state'
import userState from '@/store/user/state'
import { getListMusics } from '@/core/list'
import BackgroundTimer from 'react-native-background-timer'
import {
  startXiaoAiService,
  stopXiaoAiService,
  isNotificationsEnabled,
  requestNotificationPermission,
} from '@/utils/nativeModules/utils'

/** 结构化日志条目，供 UI 显示详细的运行状态。 */
export interface ServiceLogEntry {
  id: number
  time: string
  type: 'cmd' | 'search' | 'push' | 'info' | 'error' | 'unknown_cmd'
  message: string
  details?: Record<string, string>
}

const logListeners: Set<(entry: ServiceLogEntry) => void> = new Set()
let logIdSeq = 0

export function addLogListener(cb: (entry: ServiceLogEntry) => void): void {
  logListeners.add(cb)
}
export function removeLogListener(cb: (entry: ServiceLogEntry) => void): void {
  logListeners.delete(cb)
}

function emitLog(type: ServiceLogEntry['type'], message: string, details?: Record<string, string>): void {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const entry: ServiceLogEntry = {
    id: ++logIdSeq,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
    type,
    message,
    details,
  }
  log.info('[服务日志]', type, message, details ? JSON.stringify(details) : '')
  for (const cb of logListeners) cb(entry)
}

const DEFAULT_SOURCE = 'wy'

const SOURCE_NAMES: Record<string, string> = {
  wy: '网易云',
  tx: 'QQ音乐',
  kg: '酷狗',
  kw: '酷我',
  mg: '咪咕',
}

let latestRecordTime = 0
let pendingPlatform = ''
let pollingTimer: number | null = null
let isPolling = false
let lastHardware = ''

async function ensureHardware(did: string): Promise<string> {
  if (lastHardware) return lastHardware
  const hw = await getHardwareByDid(did)
  if (hw) lastHardware = hw
  return hw
}

async function searchAndPush(query: string, platform?: string): Promise<void> {
  if (!query) return

  const source = platform || DEFAULT_SOURCE
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索 [${sourceName}] ${query}`, { platform: source, query })
  log.info(`[小爱服务] 🔍 搜索 (${sourceName}): ${query}`)

  if (!musicSdk[source]) {
    emitLog('error', `音源 ${sourceName} 不可用，回退网易云`, { platform: source, query })
    log.info(`[小爱服务] ❌ 音源 ${sourceName} 不可用，回退网易云`)
    return searchAndPush(query, DEFAULT_SOURCE)
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    emitLog('search', `${sourceName} 未搜到: ${query}`, { platform: source, query })
    log.info(`[小爱服务] ❌ ${sourceName} 未搜到: ${query}`)
    return
  }

  const songLines = list.slice(0, 5).map((item: any, i: number) => `#${i + 1} ${item.name} - ${item.singer}`).join('\n')
  emitLog('search', `${sourceName} 结果 (共${list.length}条):\n${songLines}`, { platform: source, query, resultCount: String(list.length) })
  log.info(`[小爱服务] 📋 ${sourceName} 结果 (共${list.length}条):`)
  for (let i = 0; i < Math.min(list.length, 5); i++) {
    log.info(`  #${i + 1}: ${list[i].name} - ${list[i].singer} | 平台: ${list[i].source || '?'}`)
  }

  for (let i = 0; i < Math.min(list.length, 3); i++) {
    const item = list[i]
    const musicInfo = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
    if (!musicInfo) {
      log.info(`[小爱服务] ⏭️ 跳过 #${i + 1}: ${item.name}（转换失败）`)
      continue
    }
    try {
      await pushMusicToXiaomiSpeaker(musicInfo)
      playlistService.setDirectSong(musicInfo as LX.Music.MusicInfo)
      const lastUrl = (settingState.setting['common.xiaomusic_last_url'] || '').trim()
      emitLog('push', `推送成功: ${item.name} - ${item.singer}\nURL: ${lastUrl || '(未记录)'}`, { songName: item.name, singer: item.singer, url: lastUrl, platform: source })
      log.info(`[小爱服务] ✅ 推送成功: ${item.name}`)
      return
    } catch {
      emitLog('error', `候选 #${i + 1} ${item.name} 获取URL失败`, { songName: item.name, platform: source })
      log.info(`[小爱服务] ⏭️ 跳过 #${i + 1}: ${item.name}（获取URL失败）`)
    }
  }

  emitLog('error', `${sourceName} 所有候选均无法获取有效音频`, { platform: source, query })
  log.info(`[小爱服务] ❌ ${sourceName} 所有候选均无法获取有效音频`)
}

async function handleSingerPlay(query: string, platform?: string): Promise<void> {
  const source = platform || DEFAULT_SOURCE
  if (!musicSdk[source]) {
    log.info(`[小爱服务] ❌ 音源 ${SOURCE_NAMES[source] || source} 不可用`)
    return
  }

  log.info(`[小爱服务] 🔍 搜索歌手: ${query} (${SOURCE_NAMES[source] || source})`)

  const searchResult = await musicSdk[source].musicSearch.searchSinger(query, 1, 10, 0)
  const singers = searchResult?.list ?? []
  if (!singers.length) {
    log.info(`[小爱服务] ❌ 未找到歌手: ${query}`)
    return
  }

  const singer = singers[0]
  log.info(`[小爱服务] 歌手: ${singer.name} (ID: ${singer.id})`)

  const songsResult = await musicSdk[source].artist.getSongs(singer.id, 'hot', 100, 0)
  const songs: LX.Music.MusicInfoOnline[] = songsResult?.list ?? []
  if (!songs.length) {
    log.info(`[小爱服务] ❌ 歌手 ${singer.name} 无歌曲`)
    return
  }
  log.info(`[小爱服务] 📋 获取到 ${songs.length} 首歌曲`)
  await playlistService.pushPlaylist(songs, `${singer.name} - 热门歌曲`)
  log.info(`[小爱服务] ✅ 已推送歌手 "${singer.name}" 的歌单 (${songs.length} 首)`)
}

async function handlePlaylistSearch(query: string, platform?: string): Promise<void> {
  const source = platform || DEFAULT_SOURCE
  if (!musicSdk[source]) {
    log.info(`[小爱服务] ❌ 音源 ${SOURCE_NAMES[source] || source} 不可用`)
    return
  }

  log.info(`[小爱服务] 🔍 搜索在线歌单: ${query} (${SOURCE_NAMES[source] || source})`)

  const result = await musicSdk[source].songList.search(query, 1, 10)
  const playlists = result?.list ?? []
  if (!playlists.length) {
    log.info(`[小爱服务] ❌ 未找到匹配的歌单: ${query}`)
    return
  }

  const target = playlists[0]
  log.info(`[小爱服务] 歌单: ${target.name} (ID: ${target.id})`)

  const detail = await musicSdk[source].songList.getListDetail(target.id, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    log.info(`[小爱服务] ❌ 歌单 "${target.name}" 为空`)
    return
  }
  log.info(`[小爱服务] 📋 歌单共 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, target.name)
  log.info(`[小爱服务] ✅ 已推送在线歌单 "${target.name}" (${songs.length} 首)`)
}

/**
 * 平台定向歌单：QQ歌单/网易歌单/酷狗歌单 + 名称
 * 搜索用户在该平台账号内已导入的歌单，匹配名称后推送。
 */
async function handleOnlinePlaylistPlay(query: string, platform?: string): Promise<void> {
  const source = platform || DEFAULT_SOURCE
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索[${sourceName}]账号歌单: ${query}`, { platform: source, query })
  log.info(`[小爱服务] 🔍 搜索${sourceName}账号歌单: ${query}`)

  if (!musicSdk[source] || !musicSdk[source].user) {
    emitLog('error', `${sourceName} 用户歌单功能不可用或未登录`)
    log.info(`[小爱服务] ❌ ${sourceName} 用户歌单功能不可用`)
    return
  }

  let playlists: any[] = []
  try {
    if (source === 'tx') {
      const [created, fav] = await Promise.all([
        musicSdk[source].user.getUserPlaylists(),
        musicSdk[source].user.getFavPlaylists(1, 200).catch(() => ({ list: [] })),
      ])
      playlists = [...created, ...(fav.list || [])]
    } else if (source === 'kg') {
      const cookie = settingState.setting['common.kg_cookie'] || ''
      const result = await musicSdk[source].user.getUserPlaylists(cookie)
      playlists = [...(result.createdList || []), ...(result.collectedList || [])]
    } else if (source === 'wy') {
      const uid = userState.wy_uid
      const cookie = settingState.setting['common.wy_cookie'] || ''
      if (!uid) throw new Error('未找到网易云用户ID')
      playlists = await musicSdk[source].user.getUserPlaylists(uid, cookie)
    } else {
      emitLog('error', `${sourceName} 暂不支持歌单搜索`)
      return
    }
  } catch (err: any) {
    emitLog('error', `获取${sourceName}歌单失败: ${err?.message}`)
    log.info(`[小爱服务] ❌ 获取${sourceName}歌单失败: ${err?.message}`)
    return
  }

  const candidates = playlists.filter(p => p.name && (p.name.includes(query) || query.includes(p.name)))
  if (!candidates.length) {
    emitLog('error', `未找到匹配的${sourceName}歌单: ${query}`)
    log.info(`[小爱服务] ❌ 未找到匹配的${sourceName}歌单: ${query}`)
    return
  }

  const exactMatch = candidates.find(p => p.name === query)
  const match = exactMatch ?? candidates.sort((a, b) => b.name.length - a.name.length)[0]
  log.info(`[小爱服务] 📋 匹配歌单: ${match.name} (ID: ${match.id || match.dissid}) (歌曲数: ${match.songCount || 0})`)
  const detailId = match.id || match.dissid || match.listid
  if (!detailId) {
    emitLog('error', `歌单${match.name}缺少ID`)
    return
  }

  const detail = await musicSdk[source].songList.getListDetail(detailId, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    emitLog('error', `歌单"${match.name}"为空`)
    log.info(`[小爱服务] ❌ 歌单"${match.name}"为空`)
    return
  }
  log.info(`[小爱服务] 📋 歌单共 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, match.name)
  emitLog('push', `推送歌单: ${match.name} (${songs.length} 首)`)
  log.info(`[小爱服务] ✅ 已推送${sourceName}歌单 "${match.name}" (${songs.length} 首)`)
}

/**
 * 听在线列表：依次搜索各平台热门推荐歌单，聚合后推送。
 * 若用户已登录平台账号，后续可扩展为自动导入账号歌单。
 */
async function handleOnlineListPlay(): Promise<void> {
  emitLog('info', '正在加载在线列表...')
  log.info('[小爱服务] 加载在线列表')

  const platforms: Array<{ source: string; query: string }> = [
    { source: 'tx', query: '热门' },
    { source: 'wy', query: '热门' },
    { source: 'kg', query: '热门' },
    { source: 'kw', query: '热门' },
  ]
  let totalSongs: LX.Music.MusicInfoOnline[] = []
  let totalName = ''

  for (const { source, query } of platforms) {
    if (!musicSdk[source]) {
      log.info(`[小爱服务] 跳过: ${SOURCE_NAMES[source] || source}（音源不可用）`)
      continue
    }

    try {
      const result = await musicSdk[source].songList.search(query, 1, 3)
      const playlists = result?.list ?? []
      if (!playlists.length) continue

      const detail = await musicSdk[source].songList.getListDetail(playlists[0].id, 1)
      const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
      if (songs.length && totalSongs.length < 200) {
        totalSongs.push(...songs.slice(0, 200 - totalSongs.length))
        totalName += `${totalName ? ' / ' : ''}${playlists[0].name}`
      }
    } catch {
      log.info(`[小爱服务] ${SOURCE_NAMES[source] || source} 获取失败`)
    }
  }

  if (!totalSongs.length) {
    emitLog('error', '在线列表为空，请稍后重试')
    log.info('[小爱服务] ❌ 在线列表为空')
    return
  }

  await playlistService.pushPlaylist(totalSongs, totalName || '在线列表')
  log.info(`[小爱服务] ✅ 已推送在线列表 (${totalSongs.length} 首)`)
}

async function handleLocalListPlay(listName: string): Promise<void> {
  const allLists = [
    { id: 'default', name: listState.defaultList.name },
    { id: 'love', name: listState.loveList.name },
    ...listState.userList.map(l => ({ id: l.id, name: l.name })),
  ]

  const match = allLists.find(l => l.name.includes(listName) || listName.includes(l.name))
  if (!match) {
    log.info(`[小爱服务] ❌ 未找到本地列表: ${listName}`)
    toast(`未找到本地列表: ${listName}`)
    return
  }

  log.info(`[小爱服务] 📋 找到列表: ${match.name} (ID: ${match.id})`)
  const songs = await getListMusics(match.id)
  if (!songs.length) {
    log.info(`[小爱服务] ❌ 列表 "${match.name}" 为空`)
    toast(`列表 "${match.name}" 为空`)
    return
  }
  await playlistService.pushPlaylist(songs as LX.Music.MusicInfo[], match.name)
  log.info(`[小爱服务] ✅ 已推送本地列表 "${match.name}" (${songs.length} 首)`)
}

async function handleCommand(cmd: VoiceCommand): Promise<void> {
  const src = cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''
  const details: Record<string, string> = {}
  if (cmd.query) details.query = cmd.query
  if (cmd.platform) details.platform = cmd.platform
  log.info('[小爱服务] 处理指令:', cmd.type, 'query:', cmd.query, src)

  switch (cmd.type) {
    case 'play':
    case 'play_online': {
      const label = cmd.type === 'play' ? '点歌' : '在线点歌'
      emitLog('cmd', `${label}: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`, details)
      await searchAndPush(cmd.query, cmd.platform)
      break
    }

    case 'singer_play':
      emitLog('cmd', `播放歌手: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`, details)
      if (cmd.query) {
        await handleSingerPlay(cmd.query, cmd.platform)
      } else {
        await searchAndPush(cmd.query, cmd.platform)
      }
      break

    case 'playlist_search':
      emitLog('cmd', `搜索歌单: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`, details)
      await handlePlaylistSearch(cmd.query, cmd.platform)
      break

    case 'online_playlist_play':
      emitLog('cmd', `平台歌单: ${cmd.query} [${SOURCE_NAMES[cmd.platform] || cmd.platform}]`, details)
      await handleOnlinePlaylistPlay(cmd.query, cmd.platform)
      break

    case 'online_list_play':
      emitLog('cmd', '听在线列表', details)
      await handleOnlineListPlay()
      break

    case 'playlist_play':
      emitLog('cmd', `播放本地列表: ${cmd.query}`, details)
      await handleLocalListPlay(cmd.query)
      break

    case 'play_index':
      emitLog('cmd', `播放第 ${(cmd.index ?? 0) + 1} 首`, details)
      if (cmd.index != null) {
        try {
          await playlistService.playIndex(cmd.index)
          const cur = playlistService.getCurrent()
          if (cur) {
            toast(`正在播放第 ${cur.index + 1}/${cur.total} 首: ${cur.song.name}`)
          }
        } catch (err: any) {
          log.warn('[小爱服务] 播放索引失败:', err?.message)
          toast(err?.message || '播放失败')
        }
      }
      break

    case 'play_next':
      emitLog('cmd', '下一首', details)
      try {
        await playlistService.playNext()
        const cur = playlistService.getCurrent()
        if (cur) toast(`下一首: ${cur.song.name} (${cur.index + 1}/${cur.total})`)
      } catch (err: any) {
        log.warn('[小爱服务] 下一首失败:', err?.message)
        toast(err?.message || '已经是最后一首')
      }
      break

    case 'play_prev':
      emitLog('cmd', '上一首', details)
      try {
        await playlistService.playPrev()
        const cur = playlistService.getCurrent()
        if (cur) toast(`上一首: ${cur.song.name} (${cur.index + 1}/${cur.total})`)
      } catch (err: any) {
        log.warn('[小爱服务] 上一首失败:', err?.message)
        toast(err?.message || '已经是第一首')
      }
      break

    case 'stop':
      emitLog('cmd', '暂停播放', details)
      await stopXiaomiSpeaker()
      break

    case 'resume':
      emitLog('cmd', '继续播放', details)
      await resumeXiaomiSpeaker()
      break

    case 'set_volume':
      emitLog('info', `音量控制: ${cmd.volume}`, { volume: String(cmd.volume ?? '') })
      log.info('[小爱服务] 音量控制指令暂由音箱原生处理:', cmd.type, cmd.volume)
      break

    case 'unknown':
      emitLog('unknown_cmd', `未识别: ${cmd.raw}`, { raw: cmd.raw })
      log.info('[小爱服务] 未识别的指令:', cmd.raw)
      break
  }
}

async function pollOnce(): Promise<void> {
  try {
    const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
    const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

    if (!cookie || !did) {
      stopPolling()
      return
    }

    const hardware = await ensureHardware(did)
    if (!hardware) {
      log.warn('[小爱服务] 未获取到音箱硬件型号')
      return
    }

    const records = await fetchConversation(hardware)

    let newestTime = latestRecordTime

    for (const rec of records) {
      if (!rec.query) continue
      if (rec.time <= latestRecordTime) continue

      newestTime = Math.max(newestTime, rec.time)
      log.info('[小爱服务] 🎤 语音命令:', rec.query)

      const cmd = parseVoiceCommand(rec.query)

      if (cmd.type === 'play' && !cmd.query && cmd.platform) {
        pendingPlatform = cmd.platform
        log.info(`[小爱服务] 📌 音源已切: ${SOURCE_NAMES[cmd.platform] || cmd.platform}，等待歌名`)
        continue
      }

      if (cmd.type === 'play' && cmd.query && !cmd.platform && pendingPlatform) {
        cmd.platform = pendingPlatform
        pendingPlatform = ''
      }

      if (cmd.type === 'unknown' && pendingPlatform && rec.query.length >= 2) {
        cmd.type = 'play'
        cmd.query = rec.query.replace(/的/g, '-')
        cmd.platform = pendingPlatform
        pendingPlatform = ''
      }

      if (cmd.type !== 'unknown') {
        log.info('[小爱服务] 🔍 搜索:', cmd.query, cmd.platform ? `[${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : '')
        await handleCommand(cmd)
      } else {
        log.info('[小爱服务] ⏭️ 忽略（非歌曲指令）:', rec.query)
      }
    }

    if (newestTime > latestRecordTime) {
      latestRecordTime = newestTime
      settingActions.updateSetting({ 'common.xiaomusic_last_time': newestTime })
    }
  } catch (err: any) {
    log.warn('[小爱服务] 轮询异常:', err?.message ?? err)
  }
}

export function startPolling(): void {
  if (pollingTimer !== null) {
    log.info('[小爱服务] 轮询已在运行')
    return
  }

  const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
  const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

  if (!cookie || !did) {
    toast('请先在「设置」中配置小米 Cookie 和音箱设备 ID')
    return
  }

  latestRecordTime = (settingState.setting['common.xiaomusic_last_time'] as number) || 0
  if (latestRecordTime === 0) {
    latestRecordTime = Date.now()
  }

  isPolling = true
  const POLL_INTERVAL = 3000

  pollOnce()

  pollingTimer = BackgroundTimer.setInterval(() => {
    pollOnce()
  }, POLL_INTERVAL)

  log.info('[小爱服务] ✅ 已启动')
}

// 手动控制前台保活（通知栏锁死）：默认关闭，用户开启才挂常驻通知，关闭则移除。
// targetSdk<33 时通知权限系统自动授予；若高版本用户关闭了通知，则引导开启，
// 仍未授权则降级为「无保活」运行（不影响核心轮询）。
export async function setKeepAlive(enabled: boolean): Promise<void> {
  if (!enabled) {
    try {
      stopXiaoAiService()
    } catch {
      /* ignore */
    }
    return
  }
  let permitted = false
  try {
    permitted = await isNotificationsEnabled()
  } catch {
    /* ignore */
  }
  if (!permitted) {
    try {
      permitted = await requestNotificationPermission()
    } catch {
      /* ignore */
    }
  }
  if (permitted) {
    try {
      startXiaoAiService()
    } catch (e: any) {
      log.warn('[小爱服务] 前台保活启动失败:', e?.message)
    }
  } else {
    log.warn('[小爱服务] 通知权限未授予，未启动前台保活（进程可能被后台杀掉）')
  }
}

export function stopPolling(): void {
  if (pollingTimer !== null) {
    BackgroundTimer.clearInterval(pollingTimer)
    pollingTimer = null
  }
  isPolling = false
  log.info('[小爱服务] ⏹️ 已停止')
}

export function isServiceRunning(): boolean {
  return isPolling
}

export interface TextCommandResult {
  command: string
  type: VoiceCommandType
  typeLabel: string
  isWhitelist: boolean
  query?: string
  platform?: string
  songName?: string
  songSinger?: string
  trackIndex?: number
  trackTotal?: number
  playlistName?: string
}

const TYPE_LABELS: Record<string, string> = {
  play: '点歌',
  play_online: '在线点歌',
  play_next: '下一首',
  play_prev: '上一首',
  play_index: '播放指定曲目',
  stop: '暂停',
  resume: '继续',
  set_volume: '音量',
  singer_play: '播放歌手',
  playlist_search: '搜索歌单',
  playlist_play: '播放本地列表',
  online_list_play: '听在线列表',
  online_playlist_play: '平台歌单',
  unknown: '未识别',
}

const WHITELIST_TYPES = new Set<VoiceCommandType>([
  'play', 'play_online', 'singer_play',
  'playlist_search', 'playlist_play', 'play_index',
  'online_list_play', 'online_playlist_play',
])

export async function executeTextCommand(text: string): Promise<TextCommandResult> {
  const cmd = parseVoiceCommand(text)
  const result: TextCommandResult = {
    command: text,
    type: cmd.type,
    typeLabel: TYPE_LABELS[cmd.type] || cmd.type,
    isWhitelist: WHITELIST_TYPES.has(cmd.type),
    query: cmd.query,
    platform: cmd.platform,
  }
  if (cmd.type === 'unknown') {
    emitLog('warn', `仅支持命令：点歌、下一首、暂停、上一首、继续播放、第X首、在线搜索歌单、听在线列表、QQ歌单/网易歌单/酷狗歌单、播放本地列表/播放本地歌单`)
    return result
  }

  await handleCommand(cmd)

  const nowPlaying = playlistService.getDisplaySong()
  const cur = playlistService.getCurrent()
  if (nowPlaying) {
    result.songName = nowPlaying.name
    result.songSinger = nowPlaying.singer
  }
  if (cur) {
    result.trackIndex = cur.index
    result.trackTotal = cur.total
    result.playlistName = cur.name
  }
  return result
}

export { playlistService }
