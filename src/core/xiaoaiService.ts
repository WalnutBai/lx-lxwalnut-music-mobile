import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import { parseVoiceCommand, type VoiceCommand } from '@/utils/voiceCommandHandler'
import { toNewMusicInfo } from '@/utils'
import { PLATFORM_LABELS } from '@/config/platform'
import {
  fetchConversation,
  getHardwareByDid,
  XiaomiNotLoggedInError,
} from '@/core/xiaomusic/xiaomiCloud'
import {
  markXiaomiExternalInterruption,
  pushMusicToXiaomiSpeaker,
  setXiaomiVolume,
  stopXiaomiSpeaker,
  resumeXiaomiSpeaker,
} from '@/core/xiaomusic/push'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'
import * as xiaoaiCast from '@/core/xiaomusic/xiaoaiCast'
import musicSdk from '@/utils/musicSdk'
import settingState from '@/store/setting/state'
import settingActions from '@/store/setting/action'
import listState from '@/store/list/state'
import userState from '@/store/user/state'
import { getListMusics } from '@/core/list'
import {
  getDailyRecommendation,
  getRecommendationDayKey,
  getRecommendationSessionKey,
  preloadDailyRecommendation,
} from '@/core/dailyRecommendation'
import BackgroundTimer from 'react-native-background-timer'
import {
  startXiaoAiService,
  stopXiaoAiService,
  isNotificationsEnabled,
  requestNotificationPermission,
  acquireXiaoaiWakelock,
  releaseXiaoaiWakelock,
} from '@/utils/nativeModules/utils'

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
  for (const cb of logListeners) cb(entry)
}

function defaultSource(): string {
  const saved = settingState.setting['common.xiaomi_default_source']
  if (saved && ['wy', 'tx', 'kg', 'kw', 'mg'].includes(saved)) return saved
  return 'wy'
}

const SOURCE_NAMES = PLATFORM_LABELS

const toSeconds = (value: unknown): number => {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n)
}

let latestRecordTime = 0
let skippedHistoryLogged = false
let hardwareWarned = false
let pendingPlatform = ''
let pollingTimer: number | null = null
let isPolling = false
let isProcessingCommand = false
let lastHardware = ''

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

  if (!musicSdk[source]) {
    emitLog('error', `音源 ${sourceName} 不可用，回退网易云`, { platform: source, query })
    log.info(`XIAOAI source_fallback from=${source} to=wy reason=unavailable`)
    return searchAndPush(query, defaultSource())
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    emitLog('search', `${sourceName} 未搜到: ${query}`, { platform: source, query })
    log.error(`XIAOAI search_no_match keyword="${query}" source=${source} reason=empty_result`)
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
  if (xiaoaiCast.isCastActive()) {
    const songs = list
      .map((item: any) => toNewMusicInfo(item))
      .filter(Boolean) as LX.Music.MusicInfoOnline[]
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, query, 0)) {
      emitLog('push', `${sourceName} 已交给播放器协同播放: ${query}`, {
        platform: source,
        query,
        resultCount: String(songs.length),
      })
      return
    }
  }
  for (let i = 0; i < Math.min(list.length, 3); i++) {
    const item = list[i]
    const musicInfo = toNewMusicInfo(item) as LX.Music.MusicInfoOnline
    if (!musicInfo) {
      log.warn(
        `XIAOAI song_convert_failed index=${i + 1} name="${item.name}" reason=parse_failed action=skip`
      )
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
      return
    } catch {
      emitLog('error', `候选 #${i + 1} ${item.name} 获取URL失败`, {
        songName: item.name,
        platform: source,
      })
      log.warn(`XIAOAI push_failed index=${i + 1} name="${item.name}" reason=unknown action=skip`)
    }
  }

  emitLog('error', `${sourceName} 所有候选均无法获取有效音频`, { platform: source, query })
  log.error(`XIAOAI push_failed keyword="${query}" source=${source} stage=push reason=empty_result`)
}

async function handleSearchSong(query: string, platform?: string): Promise<void> {
  if (!query) return

  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索歌曲 [${sourceName}] ${query}`, { platform: source, query })

  if (!musicSdk[source]) {
    emitLog('error', `音源 ${sourceName} 不可用，回退网易云`, { platform: source, query })
    log.info(`XIAOAI source_fallback from=${source} to=wy reason=unavailable`)
    return handleSearchSong(query, defaultSource())
  }

  const result = await musicSdk[source].musicSearch.search(query, 1, 20, 0, {})
  const list: any[] = result?.list ?? []
  if (list.length === 0) {
    emitLog('search', `${sourceName} 未搜到: ${query}`, { platform: source, query })
    log.error(`XIAOAI search_no_match keyword="${query}" source=${source} reason=empty_result`)
    return
  }

  const songs = list
    .map((item) => toNewMusicInfo(item))
    .filter(Boolean) as LX.Music.MusicInfoOnline[]
  if (songs.length === 0) {
    emitLog('error', `${sourceName} 搜索结果转换失败`, { platform: source, query })
    log.error(`XIAOAI song_convert_failed keyword="${query}" source=${source} reason=parse_failed`)
    return
  }

  if (xiaoaiCast.isCastActive()) {
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, `${query} (${sourceName}搜索结果)`, 0)) {
      emitLog('push', `${sourceName} 搜索结果已交给播放器协同播放 (共${songs.length}条)`, {
        platform: source,
        query,
        resultCount: String(songs.length),
      })
      return
    }
  }

  await playlistService.loadPlaylistSilent(songs, `${query} (${sourceName}搜索结果)`)
  try {
    await playlistService.playIndex(0)
    const current = playlistService.getCurrent()
    if (current) {
      toast(`正在播放: ${current.song.name}`)
    }
  } catch (err: any) {
    log.warn(
      `XIAOAI push_failed keyword="${query}" source=${source} reason=${err?.message} action=queue_ready`
    )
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
}

async function handlePlaylistSearch(query: string, platform?: string): Promise<void> {
  const source = platform || defaultSource()
  if (!musicSdk[source]) {
    log.error(
      `XIAOAI playlist_search_failed source=${source} stage=source_check reason=unsupported`
    )
    return
  }

  const result = await musicSdk[source].songList.search(query, 1, 10)
  const playlists = result?.list ?? []
  if (!playlists.length) {
    log.error(`XIAOAI playlist_search_failed keyword="${query}" source=${source} reason=not_found`)
    return
  }

  const target = playlists[0]

  const detail = await musicSdk[source].songList.getListDetail(target.id, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    log.error(
      `XIAOAI playlist_play_failed stage=detail listId=${target.id} name="${target.name}" reason=empty_result`
    )
    return
  }
  if (xiaoaiCast.isCastActive()) {
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, target.name, 0)) return
  }
  await playlistService.pushPlaylist(songs, target.name)
}

async function handleOnlinePlaylistPlay(query: string, platform?: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('search', `搜索[${sourceName}]账号歌单: ${query}`, { platform: source, query })

  if (!musicSdk[source] || !musicSdk[source].user) {
    emitLog('error', `${sourceName} 用户歌单功能不可用或未登录`)
    log.error(
      `XIAOAI playlist_search_failed source=${source} stage=user_playlists reason=unsupported`
    )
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
    log.error(
      `XIAOAI playlist_fetch_failed source=${source} stage=user_playlists reason=${err?.message}`
    )
    return
  }

  const candidates = playlists.filter(
    (p) => p.name && (p.name.includes(query) || query.includes(p.name))
  )
  if (!candidates.length) {
    emitLog('error', `未找到匹配的${sourceName}歌单: ${query}`)
    log.error(`XIAOAI playlist_match_failed keyword="${query}" source=${source} reason=not_found`)
    return
  }

  const exactMatch = candidates.find((p) => p.name === query)
  const match = exactMatch ?? candidates.sort((a, b) => b.name.length - a.name.length)[0]
  const detailId = match.id || match.dissid || match.listid
  if (!detailId) {
    emitLog('error', `歌单${match.name}缺少ID`)
    return
  }

  const detail = await musicSdk[source].songList.getListDetail(detailId, 1)
  const songs: LX.Music.MusicInfoOnline[] = detail?.list ?? []
  if (!songs.length) {
    emitLog('error', `歌单"${match.name}"为空`)
    log.error(
      `XIAOAI playlist_play_failed stage=detail listId=${detailId} name="${match.name}" reason=empty_result`
    )
    return
  }
  if (xiaoaiCast.isCastActive()) {
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, match.name, 0)) {
      emitLog('push', `推送歌单: ${match.name} (${songs.length} 首)`)
      return
    }
  }
  await playlistService.pushPlaylist(songs, match.name)
  emitLog('push', `推送歌单: ${match.name} (${songs.length} 首)`)
}

async function handleDailyRecommend(platform: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('info', `正在获取${sourceName}每日推荐...`)

  let songs: LX.Music.MusicInfoOnline[] = []
  try {
    if (source !== 'tx' && source !== 'wy' && source !== 'kg') {
      emitLog('error', `${sourceName} 暂不支持每日推荐`)
      return
    }
    if (source === 'tx') {
      const account = getRecommendationSessionKey('tx')
      if (!account) throw new Error('未设置QQ音乐Cookie')
      const day = getRecommendationDayKey()
      const result = await musicSdk.tx.dailyRec.getDailyRecommend(
        0,
        async () => (await preloadDailyRecommendation('tx')).playlistIds
      )
      if (account !== getRecommendationSessionKey('tx') || day !== getRecommendationDayKey()) return
      songs = result?.list ?? []
    } else {
      songs = (await getDailyRecommendation(source)).songs
    }
  } catch (err: any) {
    emitLog('error', `获取${sourceName}每日推荐失败: ${err?.message}`)
    log.error(`XIAOAI daily_recommend_failed source=${source} reason=${err?.message}`)
    return
  }

  if (!songs.length) {
    emitLog('error', `${sourceName}每日推荐为空`)
    log.error(`XIAOAI daily_recommend_failed source=${source} reason=empty_result`)
    return
  }
  if (xiaoaiCast.isCastActive()) {
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, `${sourceName}每日推荐`, 0)) return
  }
  await playlistService.pushPlaylist(songs, `${sourceName}每日推荐`)
}

async function handleGuessRecommend(platform: string): Promise<void> {
  const source = platform || defaultSource()
  const sourceName = SOURCE_NAMES[source] || source
  emitLog('info', `正在获取${sourceName}猜你喜欢...`)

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
    log.error(`XIAOAI guess_recommend_failed source=${source} reason=${err?.message}`)
    return
  }

  if (!songs.length) {
    emitLog('error', `${sourceName}猜你喜欢为空`)
    return
  }
  if (xiaoaiCast.isCastActive()) {
    if (await xiaoaiCast.playSongsViaAppPlayer(songs, `${sourceName}猜你喜欢`, 0)) return
  }
  await playlistService.pushPlaylist(songs, `${sourceName}猜你喜欢`)
}

async function handleLocalListPlay(listName: string): Promise<void> {
  const allLists = [
    { id: 'default', name: listState.defaultList.name },
    { id: 'love', name: listState.loveList.name },
    ...listState.userList.map((l) => ({ id: l.id, name: l.name })),
  ]

  const match = allLists.find((l) => l.name.includes(listName) || listName.includes(l.name))
  if (!match) {
    log.error(`XIAOAI local_list_match_failed name="${listName}" reason=not_found`)
    toast(`未找到本地列表: ${listName}`)
    return
  }

  const songs = await getListMusics(match.id)
  if (!songs.length) {
    log.error(
      `XIAOAI local_list_play_failed listId=${match.id} name="${match.name}" stage=load reason=empty_result`
    )
    toast(`列表 "${match.name}" 为空`)
    return
  }
  if (xiaoaiCast.isCastActive()) {
    if (
      await xiaoaiCast.playSongsViaAppPlayer(songs as LX.Music.MusicInfo[], match.name, 0, match.id)
    ) {
      return
    }
  }
  await playlistService.pushPlaylist(songs as LX.Music.MusicInfo[], match.name)
}

async function handleCommand(cmd: VoiceCommand): Promise<void> {
  const details: Record<string, string> = {}
  if (cmd.query) details.query = cmd.query
  if (cmd.platform) details.platform = cmd.platform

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
          const castCur = xiaoaiCast.getAppPlayerNowPlaying()
          const current = xiaoaiCast.isCastActive() ? null : playlistService.getCurrent()
          if (castCur) {
            toast(`正在播放第 ${castCur.index + 1}/${castCur.total} 首: ${castCur.name}`)
          } else if (current) {
            toast(`正在播放第 ${current.index + 1}/${current.total} 首: ${current.song.name}`)
          }
        } catch (err: any) {
          log.warn(`XIAOAI play_index_failed index=${cmd.index} reason=${err?.message} action=skip`)
          toast(err?.message || '播放失败')
        }
      }
      break

    case 'play_next':
      emitLog('cmd', '下一首', details)
      try {
        await playlistService.playNext()
        const castCur = xiaoaiCast.getAppPlayerNowPlaying()
        const current = xiaoaiCast.isCastActive() ? null : playlistService.getCurrent()
        if (castCur) toast(`下一首: ${castCur.name} (${castCur.index + 1}/${castCur.total})`)
        else if (current)
          toast(`下一首: ${current.song.name} (${current.index + 1}/${current.total})`)
      } catch (err: any) {
        log.warn(`XIAOAI play_next_failed reason=${err?.message} action=skip`)
        toast(err?.message || '已经是最后一首')
      }
      break

    case 'play_prev':
      emitLog('cmd', '上一首', details)
      try {
        await playlistService.playPrev()
        const castCur = xiaoaiCast.getAppPlayerNowPlaying()
        const current = xiaoaiCast.isCastActive() ? null : playlistService.getCurrent()
        if (castCur) toast(`上一首: ${castCur.name} (${castCur.index + 1}/${castCur.total})`)
        else if (current)
          toast(`上一首: ${current.song.name} (${current.index + 1}/${current.total})`)
      } catch (err: any) {
        log.warn(`XIAOAI play_prev_failed reason=${err?.message} action=skip`)
        toast(err?.message || '已经是第一首')
      }
      break

    case 'stop':
      emitLog('cmd', '暂停播放', details)
      if (await xiaoaiCast.setAppPlayerPaused(true)) break
      await stopXiaomiSpeaker()
      playlistService.pauseAdvanceTimer()
      break

    case 'resume':
      emitLog('cmd', '继续播放', details)
      if (await xiaoaiCast.setAppPlayerPaused(false)) break
      await resumeXiaomiSpeaker()
      playlistService.resumeAdvanceTimer()
      break

    case 'set_volume': {
      const rawVolume = Number(cmd.volume)
      if (!Number.isFinite(rawVolume)) {
        emitLog('error', `音量参数无效: ${cmd.raw}`, details)
        break
      }
      const volume = Math.max(0, Math.min(100, Math.round(rawVolume)))
      emitLog('info', `音量控制: ${volume}`, { volume: String(volume) })
      settingActions.updateSetting({ 'common.xiaomi_volume': volume })
      log.info(`XIAOAI command_set_volume volume=${volume} action=speaker`)
      await setXiaomiVolume(volume, true)
      break
    }

    case 'unknown':
      emitLog('unknown_cmd', `未识别: ${cmd.raw}`, { raw: cmd.raw })
      log.warn(`XIAOAI command_ignored text="${cmd.raw}" reason=invalid_param`)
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
    if (!hardware) {
      if (!hardwareWarned) {
        hardwareWarned = true
        emitLog('error', `未获取到设备型号（did=${did}），无法拉取语音对话`)
      }
      return
    }
    hardwareWarned = false

    const records = await fetchConversation(hardware)
    for (const rec of records) {
      if (!rec.query) continue
      const recordTime = toSeconds(rec.time)
      if (!recordTime || recordTime <= latestRecordTime) {
        if (!skippedHistoryLogged && recordTime) {
          skippedHistoryLogged = true
          emitLog('info', `跳过历史对话（最新 ${recordTime}，基线 ${latestRecordTime}）`)
        }
        continue
      }

      skippedHistoryLogged = false
      latestRecordTime = recordTime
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
        }
        emitLog('info', `[非命令] ${rec.query}`)
      }
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message === '小米云返回 HTTP 401') {
      emitLog('error', '小米云返回 401，轮询已停止（Cookie 可能已过期）')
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
    return
  }

  const nowSeconds = Math.floor(Date.now() / 1000)
  const savedRecordTime = toSeconds(settingState.setting['common.xiaomusic_last_time'])
  const resumable =
    savedRecordTime > 0 && savedRecordTime <= nowSeconds + 60 && nowSeconds - savedRecordTime <= 60
  latestRecordTime = resumable ? savedRecordTime : nowSeconds
  skippedHistoryLogged = false

  isPolling = true
  const POLL_INTERVAL = 3000

  try {
    acquireXiaoaiWakelock()
  } catch {}

  emitLog(
    'info',
    `轮询启动中...（基线时间 ${latestRecordTime}${resumable ? '，续接上次' : '，从现在开始'}）`
  )

  pollingTimer = BackgroundTimer.setInterval(() => {
    pollOnce()
  }, POLL_INTERVAL)

  emitLog('info', '[OK] 轮询已启动 (3秒间隔)')
}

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
      log.warn(`XIAOAI keepalive_start_failed reason=${e?.message} action=continue`)
    }
  } else {
    log.warn(`XIAOAI keepalive_skipped reason=auth_failed action=continue`)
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
    } catch {}
  }
}

export function isServiceRunning(): boolean {
  return isPolling
}

type VoiceCommandType = keyof typeof TYPE_LABELS

interface TextCommandResult {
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
      `仅支持命令：点歌/播放/我要听/我想听、下一首、上一首、暂停、继续播放、第X首、音量N、搜索歌曲、在线搜索歌单、听QQ/网易/酷狗每日推荐、QQ猜你喜欢、QQ歌单/网易歌单/酷狗歌单、播放歌单/播放本地列表`
    )
    return result
  }

  await handleCommand(cmd)

  const nowPlaying = playlistService.getDisplaySong()
  const current = playlistService.getCurrent()
  if (nowPlaying) {
    result.songName = nowPlaying.name
    result.songSinger = nowPlaying.singer
  }
  if (current) {
    result.trackIndex = current.index
    result.trackTotal = current.total
    result.playlistName = current.name
  }
  return result
}

export { playlistService }
