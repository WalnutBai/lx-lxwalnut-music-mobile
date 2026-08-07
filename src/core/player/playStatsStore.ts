import BackgroundTimer from 'react-native-background-timer'
import { getPlayStats, savePlayStats } from '@/utils/data'

/**
 * 听歌统计内存存储层
 * - 启动时一次性载入到内存数组，采集器直接操作数组引用（含 playTime 原地累加）
 * - 写入走 5s 防抖，落盘后抛出 app_event.playStatsUpdated 供 UI 刷新
 * - 落盘前压缩：仅最近 KEEP_MUSIC_INFO_SIZE 条保留完整 musicInfo，更早的只留统计字段
 */

/** 最多保留的收听记录条数 */
const MAX_STATS_SIZE = 30000
/** 仅最近这些条保留完整 musicInfo（可直接重新播放） */
const KEEP_MUSIC_INFO_SIZE = 1500
const SAVE_DEBOUNCE_MS = 5000

let list: LX.Player.PlayStatsItem[] = []
let loaded = false
let dirty = false
let saveTimer: number | null = null

export const loadPlayStats = async (): Promise<LX.Player.PlayStatsItem[]> => {
  if (loaded) return list
  try {
    list = await getPlayStats()
  } catch (err: any) {
    console.log(`[听歌统计] 读取失败: ${err?.message ?? err}`)
    list = []
  }
  loaded = true
  console.log(`[听歌统计] 已载入 ${list.length} 条记录`)
  return list
}

export const isPlayStatsLoaded = () => loaded

export const getPlayStatsList = (): LX.Player.PlayStatsItem[] => list

const scheduleSave = () => {
  dirty = true
  if (saveTimer != null) return
  saveTimer = BackgroundTimer.setTimeout(() => {
    saveTimer = null
    void flushPlayStats()
  }, SAVE_DEBOUNCE_MS) as unknown as number
}

/** 采集器原地修改 item.playTime 后调用，仅触发防抖落盘 */
export const markPlayStatsDirty = () => {
  scheduleSave()
}

export const addPlayStatsItem = (item: LX.Player.PlayStatsItem): LX.Player.PlayStatsItem => {
  list.unshift(item)
  if (list.length > MAX_STATS_SIZE) list.length = MAX_STATS_SIZE
  scheduleSave()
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

/** 老记录剥离 musicInfo，控制持久化体积 */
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
