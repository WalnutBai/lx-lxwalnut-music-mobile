import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import { log } from '@/utils/log'

/**
 * Shared logging for "which list did this song start from" and "which list answers
 * the long-press locate". Both sides print the same `key`, so one line of playback
 * log plus one line of locate log is enough to tell why a jump worked or not.
 */

const TAG = '[定位]'

type RawMusic =
  | LX.Music.MusicInfo
  | LX.Download.ListItem
  | { metadata: { musicInfo: LX.Music.MusicInfo } }

export const unwrapMusicInfo = (
  raw: RawMusic | null | undefined
): LX.Music.MusicInfo | null => {
  if (!raw) return null
  if ('metadata' in raw) {
    return (raw as { metadata?: { musicInfo?: LX.Music.MusicInfo } }).metadata?.musicInfo ?? null
  }
  return raw as LX.Music.MusicInfo
}

/** Canonical list key: temporary lists report their `tempListMeta.id`. */
export const listKeyOf = (listId: string | null | undefined): string => {
  if (!listId) return ''
  if (listId === LIST_IDS.TEMP) return String(listState.tempListMeta.id ?? '')
  return listId
}

export const describeSong = (info: LX.Music.MusicInfo | null): string =>
  info
    ? `songId=${info.id} 歌名=${info.name} 歌手=${info.singer ?? ''} 源=${info.source ?? ''}`
    : 'song=<无>'

let locatorDescriber: ((listId: string) => string) | null = null

/** Wired by `core/listLocator` so this module never imports the registry itself. */
export const setLocatorDescriber = (fn: (listId: string) => string) => {
  locatorDescriber = fn
}

export const describeRegisteredLocators = (listId: string): string =>
  locatorDescriber ? locatorDescriber(listId) : '<定位器描述器未初始化>'

export const logLocateInfo = (message: string, persist = false) => {
  console.log(`${TAG} ${message}`)
  if (persist) log.warn(`${TAG} ${message}`)
}

export const logLocateFail = (reason: string, detail?: string) => {
  const text = `${TAG} ✗ 失败：${reason}${detail ? ` | ${detail}` : ''}`
  console.log(text)
  log.error(`${TAG} 失败：${reason}${detail ? ` | ${detail}` : ''}`)
}

/** Called for every track change so the playing key is always in the log. */
export const logPlayback = (
  rawListId: string | null,
  rawMusic: RawMusic | null,
  playIndex: number
) => {
  const info = unwrapMusicInfo(rawMusic)
  const key = listKeyOf(rawListId)
  const text = `播放 listId=${rawListId ?? '<空>'} key=${key || '<空>'} 序号=${playIndex} ${describeSong(
    info
  )} 匹配定位器=${describeRegisteredLocators(key)}`
  console.log(`${TAG} ${text}`)
  log.warn(`${TAG} 播放 key=${key || '<空>'} 序号=${playIndex} ${describeSong(info)}`)
}
