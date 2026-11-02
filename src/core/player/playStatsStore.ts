import BackgroundTimer from 'react-native-background-timer'
import { getPlayStats, savePlayStats } from '@/utils/data'

const MAX_STATS_SIZE = 30000
const KEEP_MUSIC_INFO_SIZE = 1500
const SAVE_DEBOUNCE_MS = 5000

let list: LX.Player.PlayStatsItem[] = []
let loaded = false
let dirty = false
let readCorrupted = false
let saveTimer: number | null = null

export const loadPlayStats = async (): Promise<LX.Player.PlayStatsItem[]> => {
  if (loaded) return list
  try {
    list = await getPlayStats()
    readCorrupted = false
  } catch (err: any) {
    console.log(`[听歌统计] 读取失败: ${err?.message ?? err}，保留磁盘数据、本次不落盘`)
    list = []
    readCorrupted = true
  }
  loaded = true
  console.log(`[听歌统计] 已载入 ${list.length} 条记录`)
  return list
}

export const isPlayStatsLoaded = () => loaded

export const getPlayStatsList = (): LX.Player.PlayStatsItem[] => list
export const replacePlayStats = async (nextList: LX.Player.PlayStatsItem[]) => {
  await loadPlayStats()
  list = nextList
  readCorrupted = false
  dirty = true
  await flushPlayStats()
}

const scheduleSave = () => {
  dirty = true
  if (saveTimer != null) return
  saveTimer = BackgroundTimer.setTimeout(() => {
    saveTimer = null
    void flushPlayStats()
  }, SAVE_DEBOUNCE_MS) as unknown as number
}

export const markPlayStatsDirty = () => {
  scheduleSave()
}

export const addPlayStatsItem = (item: LX.Player.PlayStatsItem): LX.Player.PlayStatsItem => {
  list.unshift(item)
  if (list.length > MAX_STATS_SIZE) list.length = MAX_STATS_SIZE
  scheduleSave()
  global.app_event.playStatsUpdated()
  return item
}

export const removePlayStatsItem = (id: string) => {
  const index = list.findIndex((i) => i.id === id)
  if (index < 0) return
  list.splice(index, 1)
  scheduleSave()
  void flushPlayStats()
}

export const removePlayStatsItems = (ids: string[]) => {
  if (!ids.length) return
  const idSet = new Set(ids)
  list = list.filter((i) => !idSet.has(i.id))
  scheduleSave()
  void flushPlayStats()
}

export const clearPlayStats = () => {
  list.splice(0, list.length)
  scheduleSave()
  void flushPlayStats()
}

const compact = () => {
  for (let i = KEEP_MUSIC_INFO_SIZE; i < list.length; i++) {
    if (list[i].musicInfo) list[i].musicInfo = null
  }
}

export const flushPlayStats = async () => {
  if (saveTimer != null) {
    BackgroundTimer.clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!dirty) return
  if (readCorrupted) {
    console.log(
      '[听歌统计] 读取曾失败，本次跳过落盘以保留磁盘数据（重启 App 后若读取成功将恢复正常）'
    )
    dirty = false
    return
  }
  dirty = false
  try {
    compact()
    await savePlayStats(list)
    global.app_event.playStatsUpdated()
  } catch (err: any) {
    console.log(`[听歌统计] 落盘失败: ${err?.message ?? err}，已保留内存数据，下次继续重试`)
    dirty = true
  }
}
