import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { parseVoiceCommand, type VoiceCommand } from '@/utils/voiceCommandHandler'
import { toNewMusicInfo } from '@/utils'
import { fetchConversation, loginWithCookie, getHardwareByDid, XiaomiNotLoggedInError } from '@/core/xiaomusic/xiaomiCloud'
import {
  markXiaomiExternalInterruption,
  pushMusicToXiaomiSpeaker,
  stopXiaomiSpeaker,
  resumeXiaomiSpeaker,
} from '@/core/xiaomusic/push'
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
  acquireXiaoaiWakelock,
  releaseXiaoaiWakelock,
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

function emitLog(
  type: ServiceLogEntry['type'],
  message: string,
  details?: Record<string, string>
): void {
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

function defaultSource(): string {
  const saved = settingState.setting['common.xiaomi_default_source']
  if (saved && ['wy', 'tx', 'kg', 'kw', 'mg'].includes(saved)) return saved
  return 'wy'
}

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
let isProcessingCommand = false
let lastHardware = ''
let authFailureNotified = false

async function ensureHardware(did: string): Promise<string> {
  if (lastHardware) return lastHardware
  const hw = await getHardwareByDid(did)
  if (hw) lastHardware = hw
  return hw
}

async function searchAndPush(query: string, platform?: string): Promise<void> {
  if (!query) return

  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索 [${sourceName}] ${query}`, { platform: source, query })
  log.info(`[小爱服务] [SEARCH] 搜索 (${sourceName}): ${query}`)

  if (!musicSdk[source]) {
    emitLog('error', `音源 ${sourceName} 不可用，回退网易云`, { platform: source, query })
    log.info(`[小爱服务] [FAIL] 音源 ${sourceName} 不可用，回退网易云`)
    return searchAndPush(query, defaultSource())
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    emitLog('search', `${sourceName} 未搜到: ${query}`, { platform: source, query })
    log.info(`[小爱服务] [FAIL] ${sourceName} 未搜到: ${query}`)
    return
  }

  const songLines = list
    .slice(0, 5)
    .map((item: any, i: number) => `#${i + 1} ${item.name} - ${item.singer}`)
    .join('\n')
  emitLog('search', `${sourceName} 结果 (共${list.length}条):\n${songLines}`, {
    platform: source,
    query,
    resultCount: String(list.length),
  })
  log.info(`[小爱服务] [LIST] ${sourceName} 结果 (共${list.length}条):`)
  for (let i = 0; i < Math.min(list.length, 5); i++) {
    log.info(`  #${i + 1}: ${list[i].name} - ${list[i].singer} | 平台: ${list[i].source || '?'}`)
  }

  for (let i = 0; i < Math.min(list.length, 3); i++) {
    const item = list[i]
    const musicInfo = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
    if (!musicInfo) {
      log.info(`[小爱服务] [SKIP] 跳过 #${i + 1}: ${item.name}（转换失败）`)
      continue
    }
    try {
      await pushMusicToXiaomiSpeaker(musicInfo)
      playlistService.setDirectSong(musicInfo as LX.Music.MusicInfo)
      const lastUrl = (settingState.setting['common.xiaomusic_last_url'] || '').trim()
      emitLog('push', `推送成功: ${item.name} - ${item.singer}\\nURL: ${lastUrl || '(未记录)'}`, {
        songName: item.name,
        singer: item.singer,
        url: lastUrl,
        platform: source,
      })
      log.info(`[小爱服务] [OK] 推送成功: ${item.name}，已同步卡片状态`)
      return
    } catch {
      emitLog('error', `候选 #${i + 1} ${item.name} 获取URL失败`, {
        songName: item.name,
        platform: source,
      })
      log.info(`[小爱服务] [SKIP] 跳过 #${i + 1}: ${item.name}（获取URL失败）`)
    }
  }

  emitLog('error', `${sourceName} 所有候选均无法获取有效音频`, { platform: source, query })
  log.info(`[小爱服务] [FAIL] ${sourceName} 所有候选均无法获取有效音频`)
}

/**
 * 搜索歌曲XXX：与点歌相同的搜索，把全部搜索结果加入队列（替换原队列），
 * 并立即推送第一首播放；用户可说「第X首」切换队列中的其他曲目。
 */
async function handleSearchSong(query: string, platform?: string): Promise<void> {
  if (!query) return

  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索歌曲 [${sourceName}] ${query}`, { platform: source, query })
  log.info(`[小爱服务] [SEARCH] 搜索歌曲 (${sourceName}): ${query}`)

  if (!musicSdk[source]) {
    emitLog('error', `音源 ${sourceName} 不可用，回退网易云`, { platform: source, query })
    log.info(`[小爱服务] [FAIL] 音源 ${sourceName} 不可用，回退网易云`)
    return handleSearchSong(query, defaultSource())
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    emitLog('search', `${sourceName} 未搜到: ${query}`, { platform: source, query })
    log.info(`[小爱服务] [FAIL] ${sourceName} 未搜到: ${query}`)
    return
  }

  const songs = list
    .map((item) => toNewMusicInfo(item))
    .filter(Boolean) as LX.Music.MusicInfoOnline[]
  if (songs.length === 0) {
    emitLog('error', `${sourceName} 搜索结果转换失败`, { platform: source, query })
    log.info(`[小爱服务] [FAIL] ${sourceName} 搜索结果转换失败`)
    return
  }

  // 全量加入队列（替换原队列），并立即推第一首播放
  await playlistService.loadPlaylistSilent(songs, `${query} (${sourceName}搜索结果)`)
  try {
    await playlistService.playIndex(0)
    const cur = playlistService.getCurrent()
    if (cur) {
      toast(`正在播放: ${cur.song.name}`)
      log.info(`[小爱服务] [OK] 已推送第 1/${cur.total} 首: ${cur.song.name} - ${cur.song.singer}`)
    }
  } catch (err: any) {
    log.warn(`[小爱服务] [FAIL] 第 1 首推送失败: ${err?.message}（队列已就绪，可说「第X首」换曲）`)
  }

  const songLines = songs
    .slice(0, 10)
    .map((m, i) => `#${i + 1} ${m.name} - ${m.singer}`)
    .join('\n')
  emitLog('push', `${sourceName} 搜索结果已加入队列 (共${songs.length}条):\n${songLines}`, {
    platform: source,
    query,
    resultCount: String(songs.length),
  })
  log.info(`[小爱服务] [LIST] ${sourceName} 搜索结果队列 (共${songs.length}条):`)
  for (let i = 0; i < songs.length; i++) {
    log.info(`  #${i + 1}: ${songs[i].name} - ${songs[i].singer}`)
  }
}

async function handlePlaylistSearch(query: string, platform?: string): Promise<void> {
  const source = platform || defaultSource()
  if (!musicSdk[source]) {
    log.info(`[小爱服务] [FAIL] 音源 ${SOURCE_NAMES[source] || source} 不可用`)
    return
  }

  log.info(`[小爱服务] [SEARCH] 搜索在线歌单: ${query} (${SOURCE_NAMES[source] || source})`)

  const result = await musicSdk[source].songList.search(query, 1, 10)
  const playlists = result?.list ?? []
  if (!playlists.length) {
    log.info(`[小爱服务] [FAIL] 未找到匹配的歌单: ${query}`)
    return
  }

  const target = playlists[0]
  log.info(`[小爱服务] 歌单: ${target.name} (ID: ${target.id})`)

  const detail = await musicSdk[source].songList.getListDetail(target.id, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    log.info(`[小爱服务] [FAIL] 歌单 "${target.name}" 为空`)
    return
  }
  log.info(`[小爱服务] [LIST] 歌单共 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, target.name)
  log.info(`[小爱服务] [OK] 已推送在线歌单 "${target.name}" (${songs.length} 首)`)
}

/**
 * 平台定向歌单：QQ歌单/网易歌单/酷狗歌单 + 名称
 * 搜索用户在该平台账号内已导入的歌单，匹配名称后推送。
 */
async function handleOnlinePlaylistPlay(query: string, platform?: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索[${sourceName}]账号歌单: ${query}`, { platform: source, query })
  log.info(`[小爱服务] [SEARCH] 搜索${sourceName}账号歌单: ${query}`)

  if (!musicSdk[source] || !musicSdk[source].user) {
    emitLog('error', `${sourceName} 用户歌单功能不可用或未登录`)
    log.info(`[小爱服务] [FAIL] ${sourceName} 用户歌单功能不可用`)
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
    log.info(`[小爱服务] [FAIL] 获取${sourceName}歌单失败: ${err?.message}`)
    return
  }

  const candidates = playlists.filter(
    (p) => p.name && (p.name.includes(query) || query.includes(p.name))
  )
  if (!candidates.length) {
    emitLog('error', `未找到匹配的${sourceName}歌单: ${query}`)
    log.info(`[小爱服务] [FAIL] 未找到匹配的${sourceName}歌单: ${query}`)
    return
  }

  const exactMatch = candidates.find((p) => p.name === query)
  const match = exactMatch ?? candidates.sort((a, b) => b.name.length - a.name.length)[0]
  log.info(
    `[小爱服务] [LIST] 匹配歌单: ${match.name} (ID: ${match.id || match.dissid}) (歌曲数: ${match.songCount || 0})`
  )
  const detailId = match.id || match.dissid || match.listid
  if (!detailId) {
    emitLog('error', `歌单${match.name}缺少ID`)
    return
  }

  const detail = await musicSdk[source].songList.getListDetail(detailId, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    emitLog('error', `歌单"${match.name}"为空`)
    log.info(`[小爱服务] [FAIL] 歌单"${match.name}"为空`)
    return
  }
  log.info(`[小爱服务] [LIST] 歌单共 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, match.name)
  emitLog('push', `推送歌单: ${match.name} (${songs.length} 首)`)
  log.info(`[小爱服务] [OK] 已推送${sourceName}歌单 "${match.name}" (${songs.length} 首)`)
}

async function handleDailyRecommend(platform: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('info', `正在获取${sourceName}每日推荐...`)
  log.info(`[小爱服务] [MUSIC] 获取${sourceName}每日推荐`)

  let songs: LX.Music.MusicInfoOnline[] = []
  try {
    if (source === 'tx') {
      const cookie = settingState.setting['common.tx_cookie']
      if (!cookie) throw new Error('未设置QQ音乐Cookie')
      const result = await musicSdk[source].dailyRec.getDailyRecommend()
      songs = result?.list ?? []
    } else if (source === 'wy') {
      const cookie = settingState.setting['common.wy_cookie']
      if (!cookie) throw new Error('未设置网易云Cookie')
      const result = await musicSdk[source].dailyRec.getList(cookie)
      songs = result?.list ?? []
    } else if (source === 'kg') {
      const cookie = settingState.setting['common.kg_cookie']
      if (!cookie) throw new Error('未设置酷狗Cookie')
      const result = await musicSdk[source].dailyRec.getRecommendSongs()
      songs = result ?? []
    } else {
      emitLog('error', `${sourceName} 暂不支持每日推荐`)
      return
    }
  } catch (err: any) {
    emitLog('error', `获取${sourceName}每日推荐失败: ${err?.message}`)
    log.info(`[小爱服务] [FAIL] 获取${sourceName}每日推荐失败: ${err?.message}`)
    return
  }

  if (!songs.length) {
    emitLog('error', `${sourceName}每日推荐为空`)
    log.info(`[小爱服务] [FAIL] ${sourceName}每日推荐为空`)
    return
  }
  log.info(`[小爱服务] [LIST] ${sourceName}每日推荐 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, `${sourceName}每日推荐`)
  log.info(`[小爱服务] [OK] 已推送${sourceName}每日推荐 (${songs.length} 首)`)
}

async function handleGuessRecommend(platform: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('info', `正在获取${sourceName}猜你喜欢...`)
  log.info(`[小爱服务] [MUSIC] 获取${sourceName}猜你喜欢`)

  let songs: LX.Music.MusicInfoOnline[] = []
  try {
    if (source === 'tx') {
      const cookie = settingState.setting['common.tx_cookie']
      if (!cookie) throw new Error('未设置QQ音乐Cookie')
      const result = await musicSdk[source].dailyRec.getGuessRecommend()
      songs = result?.list ?? []
    } else {
      emitLog('error', `${sourceName} 暂不支持猜你喜欢`)
      return
    }
  } catch (err: any) {
    emitLog('error', `获取${sourceName}猜你喜欢失败: ${err?.message}`)
    log.info(`[小爱服务] [FAIL] 获取${sourceName}猜你喜欢失败: ${err?.message}`)
    return
  }

  if (!songs.length) {
    emitLog('error', `${sourceName}猜你喜欢为空`)
    return
  }
  log.info(`[小爱服务] [LIST] ${sourceName}猜你喜欢 ${songs.length} 首`)
  await playlistService.pushPlaylist(songs, `${sourceName}猜你喜欢`)
  log.info(`[小爱服务] [OK] 已推送${sourceName}猜你喜欢 (${songs.length} 首)`)
}

async function handleLocalListPlay(listName: string): Promise<void> {
  const allLists = [
    { id: 'default', name: listState.defaultList.name },
    { id: 'love', name: listState.loveList.name },
    ...listState.userList.map((l) => ({ id: l.id, name: l.name })),
  ]

  const match = allLists.find((l) => l.name.includes(listName) || listName.includes(l.name))
  if (!match) {
    log.info(`[小爱服务] [FAIL] 未找到本地列表: ${listName}`)
    toast(`未找到本地列表: ${listName}`)
    return
  }

  log.info(`[小爱服务] [LIST] 找到列表: ${match.name} (ID: ${match.id})`)
  const songs = await getListMusics(match.id)
  if (!songs.length) {
    log.info(`[小爱服务] [FAIL] 列表 "${match.name}" 为空`)
    toast(`列表 "${match.name}" 为空`)
    return
  }
  await playlistService.pushPlaylist(songs as LX.Music.MusicInfo[], match.name)
  log.info(`[小爱服务] [OK] 已推送本地列表 "${match.name}" (${songs.length} 首)`)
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
      emitLog(
        'cmd',
        `${label}: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`,
        details
      )
      await searchAndPush(cmd.query, cmd.platform)
      break
    }

    case 'search_song':
      emitLog(
        'cmd',
        `搜索歌曲: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`,
        details
      )
      await handleSearchSong(cmd.query, cmd.platform)
      break

    case 'daily_recommend':
      emitLog('cmd', `${SOURCE_NAMES[cmd.platform || ''] || ''}每日推荐`, details)
      if (cmd.platform) await handleDailyRecommend(cmd.platform)
      break

    case 'guess_recommend':
      emitLog('cmd', `${SOURCE_NAMES[cmd.platform || ''] || ''}猜你喜欢`, details)
      if (cmd.platform) await handleGuessRecommend(cmd.platform)
      break

    case 'playlist_search':
      emitLog(
        'cmd',
        `搜索歌单: ${cmd.query}${cmd.platform ? ` [${SOURCE_NAMES[cmd.platform] || cmd.platform}]` : ''}`,
        details
      )
      await handlePlaylistSearch(cmd.query, cmd.platform)
      break

    case 'online_playlist_play':
      emitLog(
        'cmd',
        `平台歌单: ${cmd.query} [${SOURCE_NAMES[cmd.platform] || cmd.platform}]`,
        details
      )
      await handleOnlinePlaylistPlay(cmd.query, cmd.platform)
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
      playlistService.pauseAdvanceTimer()
      log.info('[小爱服务] [PAUSE] 暂停时已完全清除自动连播定时器')
      break

    case 'resume':
      emitLog('cmd', '继续播放', details)
      await resumeXiaomiSpeaker()
      playlistService.resumeAdvanceTimer()
      log.info('[小爱服务] [RESUME] 恢复后已按当前歌曲全长重新排程自动连播')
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
  if (isProcessingCommand) return

  try {
    const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
    const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

    if (!cookie || !did) {
      stopPolling()
      return
    }

    const hardware = await ensureHardware(did)
    if (!hardware) return

    const records = await fetchConversation(hardware)
    authFailureNotified = false
    for (const rec of records) {
      if (!rec.query) continue
      if (rec.time <= latestRecordTime) continue

      latestRecordTime = Math.max(latestRecordTime, rec.time)
      settingActions.updateSetting({ 'common.xiaomusic_last_time': latestRecordTime })

      const cmd = parseVoiceCommand(rec.query)

      if (cmd.type === 'play' && !cmd.query && cmd.platform) {
        pendingPlatform = cmd.platform
        emitLog('info', `[PIN] 音源已切: ${SOURCE_NAMES[cmd.platform] || cmd.platform}，等待歌名`)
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
        emitLog('cmd', `[命令] ${rec.query}`)
        isProcessingCommand = true
        try {
          await handleCommand(cmd)
        } finally {
          isProcessingCommand = false
        }
      } else {
        const interrupted = markXiaomiExternalInterruption()
        if (interrupted) {
          playlistService.pauseAdvanceTimer()
          emitLog('info', `外部操作打断播放，已冻结 ${interrupted.position.toFixed(2)} 秒`, {
            position: interrupted.position.toFixed(2),
            duration: interrupted.duration.toFixed(2),
          })
          log.info('[小爱服务] [INTERRUPT] 外部命令已冻结断点与自动连播计时器')
        }
        emitLog('info', `[非命令] ${rec.query}`)
      }
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message === '小米云返回 HTTP 401') {
      if (!authFailureNotified) {
        authFailureNotified = true
        toast('小米云 CK 刷新后仍鉴权失败，请重新登录小米账号并重新获取 CK')
      }
      emitLog('error', '小米云 CK 自动刷新后仍返回 401')
      stopPolling()
      return
    }
    if (err instanceof XiaomiNotLoggedInError) {
      emitLog('error', `[小米云] ${err.message}`)
      stopPolling()
      return
    }
    emitLog('error', `轮询异常: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export function startPolling(): void {
  if (pollingTimer !== null) {
    emitLog('info', '轮询已在运行')
    return
  }

  const cookie = (settingState.setting['common.xiaomi_cookie'] || '').trim()
  const did = (settingState.setting['common.xiaomusic_did'] || '').trim()

  if (!cookie || !did) {
    emitLog('warn', 'Cookie或设备ID为空，无法启动轮询')
    // 未配置时静默处理，不弹「请先配置小米 Cookie 和音箱设备 ID」提醒，
    // 避免用户误开开关/未打算配置时被连续打扰
    return
  }

  latestRecordTime = (settingState.setting['common.xiaomusic_last_time'] as number) || 0
  if (latestRecordTime === 0) {
    latestRecordTime = Date.now()
  }

  isPolling = true
  const POLL_INTERVAL = 3000

  // 锁屏保活：持有 PARTIAL_WAKE_LOCK，让 CPU 在锁屏后保持唤醒，否则 BackgroundTimer
  // 定时器与 fetch 在深度睡眠下被无限推迟（release 锁屏后不推送/延迟几分钟的根因）。
  try {
    acquireXiaoaiWakelock()
  } catch {
    /* 原生未实现时忽略 */
  }

  authFailureNotified = false
  emitLog('info', '轮询启动中...')

  pollingTimer = BackgroundTimer.setInterval(() => {
    pollOnce()
  }, POLL_INTERVAL)

  emitLog('info', '[OK] 轮询已启动 (3秒间隔)')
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
  const wasRunning = pollingTimer !== null
  if (pollingTimer !== null) {
    BackgroundTimer.clearInterval(pollingTimer)
    pollingTimer = null
  }
  isPolling = false
  if (wasRunning) {
    try {
      releaseXiaoaiWakelock()
    } catch {
      /* 原生未实现时忽略 */
    }
  }
  log.info('[小爱服务] [STOP] 已停止')
}

export function isServiceRunning(): boolean {
  return isPolling
}

// 类型补全：原先 VoiceCommandType 未声明（仅类型位置、无运行时影响），取自 TYPE_LABELS 的 key
type VoiceCommandType = keyof typeof TYPE_LABELS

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
  search_song: '搜索歌曲',
  play_online: '在线点歌',
  play_next: '下一首',
  play_prev: '上一首',
  play_index: '播放指定曲目',
  stop: '暂停',
  resume: '继续',
  set_volume: '音量',
  playlist_search: '搜索歌单',
  playlist_play: '播放本地列表',
  online_playlist_play: '平台歌单',
  daily_recommend: '每日推荐',
  guess_recommend: '猜你喜欢',
  unknown: '未识别',
}

const WHITELIST_TYPES = new Set<VoiceCommandType>([
  'play',
  'play_online',
  'search_song',
  'playlist_search',
  'playlist_play',
  'play_index',
  'online_playlist_play',
  'daily_recommend',
  'guess_recommend',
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
    emitLog(
      'warn',
      `仅支持命令：点歌、下一首、暂停、上一首、继续播放、第X首、在线搜索歌单、听QQ/听网易/听酷狗每日推荐、QQ歌单/网易歌单/酷狗歌单、播放本地列表/播放本地歌单`
    )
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
