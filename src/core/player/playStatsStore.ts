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
    console.log(`[PLAYER][stats] read_failed: ${err?.message ?? err}, keep disk data, skip persist`)
    list = []
    readCorrupted = true
  }
  loaded = true
  console.log(`[PLAYER][stats] loaded count=${list.length}`)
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
      '[PLAYER][stats] read_failed_before action=skip_persist reason=keep_disk_data (recovers after app restart when read succeeds)'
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
    console.log(
      `[PLAYER][stats] persist_failed: ${err?.message ?? err}, memory data kept, retry later`
    )
    dirty = true
  }
}
