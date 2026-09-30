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
/** 读取磁盘失败时置位：禁止后续落盘用空数组覆盖磁盘上的真实数据，避免二次损坏 */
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
/** 用备份或同步数据替换内存统计并立即落盘。 */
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

/** 采集器原地修改 item.playTime 后调用，仅触发防抖落盘 */
export const markPlayStatsDirty = () => {
  scheduleSave()
}

export const addPlayStatsItem = (item: LX.Player.PlayStatsItem): LX.Player.PlayStatsItem => {
  list.unshift(item)
  if (list.length > MAX_STATS_SIZE) list.length = MAX_STATS_SIZE
  scheduleSave()
  // 内存数组已变更（最近播放按 playedAt 重排的依据），立即通知 UI 刷新，不等 5s 防抖落盘，
  // 避免数据已重排而界面仍显示旧顺序、点击时列表内容与数据错位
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
  if (readCorrupted) {
    // 启动读取曾失败：磁盘上可能仍有真实数据，绝不用空数组覆盖
    console.log('[听歌统计] 读取曾失败，本次跳过落盘以保留磁盘数据（重启 App 后若读取成功将恢复正常）')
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
