import { LIST_IDS } from '@/config/constant'
import listState from '@/store/list/state'
import { createLog, LOG_SOURCE } from '@/utils/log'

/**
 * Shared logging for "which list did this song start from" and "which list answers
 * the long-press locate". Both sides print the same `key`, so one line of playback
 * log plus one line of locate log is enough to tell why a jump worked or not.
 */

const TAG = '[LOCATE][list]'
const writer = createLog(LOG_SOURCE.LOCATE, 'list')

type RawMusic =
  | LX.Music.MusicInfo
  | LX.Download.ListItem
  | { metadata: { musicInfo: LX.Music.MusicInfo } }

export const unwrapMusicInfo = (raw: RawMusic | null | undefined): LX.Music.MusicInfo | null => {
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
    ? `songId=${info.id} name=${info.name} singer=${info.singer ?? ''} source=${info.source ?? ''}`
    : 'song=none'

let locatorDescriber: ((listId: string) => string) | null = null

/** Wired by `core/listLocator` so this module never imports the registry itself. */
export const setLocatorDescriber = (fn: (listId: string) => string) => {
  locatorDescriber = fn
}

export const describeRegisteredLocators = (listId: string): string =>
  locatorDescriber ? locatorDescriber(listId) : 'locator_describer_uninitialized'

export const logLocateInfo = (message: string, persist = false) => {
  console.log(`${TAG} ${message}`)
  if (persist) writer.warn(message)
}

export const logLocateFail = (reason: string, detail?: string) => {
  const text = `failed reason=${reason}${detail ? ` | ${detail}` : ''}`
  console.log(`${TAG} ${text}`)
  writer.error(text)
}

/** Called for every track change so the playing key is always in the log. */
export const logPlayback = (
  rawListId: string | null,
  rawMusic: RawMusic | null,
  playIndex: number,
  sourceListId?: string | null
) => {
  const info = unwrapMusicInfo(rawMusic)
  const queueKey = listKeyOf(rawListId)
  const sourceKey = listKeyOf(sourceListId)
  const key = sourceKey || queueKey
  const text = `playback listId=${rawListId ?? 'none'} queue=${queueKey || 'none'} source=${
    sourceKey || 'none'
  } key=${key || 'none'} index=${playIndex} ${describeSong(
    info
  )} locator=${describeRegisteredLocators(key)}`
  console.log(`${TAG} ${text}`)
  writer.warn(
    `playback key=${key || 'none'} queue=${queueKey || 'none'} index=${playIndex} ${describeSong(info)}`
  )
}
