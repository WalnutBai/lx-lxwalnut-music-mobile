import { setNavActiveId } from '@/core/common'
import commonState from '@/store/common/state'
import listState from '@/store/list/state'
import playerState from '@/store/player/state'
import { LIST_IDS, type NAV_ID_Type } from '@/config/constant'
import { toast } from '@/utils/tools'
import {
  describeRegisteredLocators,
  describeSong,
  listKeyOf,
  logLocateFail,
  logLocateInfo,
  setLocatorDescriber,
  unwrapMusicInfo,
} from '@/core/listLocateLog'

/**
 * Locating a playing song back to the list it was started from.
 *
 * Every list that can be played from owns a key (its play-list id). Whoever renders
 * that list registers a locator under the same key, so the player never has to guess
 * from string prefixes which page a list belongs to.
 */

export interface ListLocator {
  /**
   * Nav page that owns the list. Omit for pushed screens, which are already on top.
   * A function keeps platform aliases (tx / kg playlist pages share one page).
   */
  navId?: NAV_ID_Type | (() => NAV_ID_Type)
  /** Higher wins when several locators match the same key. Default 0. */
  priority?: number
  /** Whether the list UI is currently on screen; active locators win over hidden ones. */
  isActive?: () => boolean
  /**
   * Bring the list UI into view (open overlay / switch tab).
   * - `false` → 放弃本次定位
   * - `true`  → 列表 UI 是这次才打开的，等它挂载后**重新定位**再滚动
   * - `void`  → UI 已在位，直接进入滚动
   */
  activate?: (musicInfo: LX.Music.MusicInfo) => boolean | void
  /**
   * Scroll the list so the playing song is visible.
   * `true` = 找到了并已滚动，`false` = 列表里没有这首歌，`undefined` = 已下发但无法确认。
   */
  scroll: (musicInfo: LX.Music.MusicInfo) => boolean | void
  /** Delay between activation and scrolling, in ms. */
  delay?: number
}

/** Opens a list whose UI is not mounted yet (pushes the detail screen). */
export type ListOpener = (
  listId: string,
  musicInfo: LX.Music.MusicInfo
) => boolean | void | Promise<boolean | void>

type KeyMatcher = (listId: string) => boolean

interface LocatorEntry {
  match: KeyMatcher
  locator: ListLocator
  order: number
  /** Human readable key, only used by the locate logs. */
  label: string
}

interface OpenerEntry {
  match: KeyMatcher
  open: ListOpener
  order: number
  label: string
}

const DEFAULT_DELAY = 200
const REOPEN_DELAY = 600
const MAX_ATTEMPTS = 3
const MAX_DUMP = 60

let orderSeed = 0
const locators: LocatorEntry[] = []
const openers: OpenerEntry[] = []

const toMatcher = (key: string | KeyMatcher): KeyMatcher =>
  typeof key === 'function' ? key : (listId) => listId === key

const toLabel = (key: string | KeyMatcher): string =>
  typeof key === 'function' ? '<matcher>' : key

export const registerListLocator = (key: string | KeyMatcher, locator: ListLocator) => {
  const entry: LocatorEntry = {
    match: toMatcher(key),
    locator,
    order: ++orderSeed,
    label: toLabel(key),
  }
  locators.push(entry)
  return () => {
    const index = locators.indexOf(entry)
    if (index > -1) locators.splice(index, 1)
  }
}

export const registerListOpener = (key: string | KeyMatcher, open: ListOpener) => {
  const entry: OpenerEntry = {
    match: toMatcher(key),
    open,
    order: ++orderSeed,
    label: toLabel(key),
  }
  openers.push(entry)
  return () => {
    const index = openers.indexOf(entry)
    if (index > -1) openers.splice(index, 1)
  }
}

/** Nav pages that render the same "my playlists" page (one page, three aliases). */
export const ONLINE_PLAYLIST_NAV_IDS: NAV_ID_Type[] = [
  'nav_my_playlist',
  'nav_tx_playlist',
  'nav_kg_playlist',
]

export const isOnlinePlaylistNav = (navId: NAV_ID_Type) =>
  ONLINE_PLAYLIST_NAV_IDS.includes(navId)

/** Keys owned by the user's own lists (default / love / download / created lists). */
export const isUserListKey = (listId: string) =>
  listId === LIST_IDS.DEFAULT ||
  listId === LIST_IDS.LOVE ||
  listId === LIST_IDS.DOWNLOAD ||
  listState.allList.some((item) => item.id === listId)

export const getPlayingMusicInfo = (): LX.Music.MusicInfo | null =>
  unwrapMusicInfo(playerState.playMusicInfo.musicInfo)

/** Canonical key of the list that owns the playing song. */
export const getPlayingListId = (): string => listKeyOf(playerState.playMusicInfo.listId)

const isActiveEntry = (entry: LocatorEntry) =>
  entry.locator.isActive ? entry.locator.isActive() : true

const navIdOf = (locator: ListLocator): NAV_ID_Type | undefined =>
  typeof locator.navId === 'function' ? locator.navId() : locator.navId

/** One registry row: `key|nav=...|prio=...|active=...` */
const describeEntry = (entry: LocatorEntry) => {
  const nav = navIdOf(entry.locator)
  return `${entry.label}|nav=${nav ?? '-'}|prio=${entry.locator.priority ?? 0}|${
    isActiveEntry(entry) ? 'active' : 'hidden'
  }`
}

/** Used by the playback log and by the failure dump. */
const describeMatchingLocators = (listId: string): string => {
  const matched = locators.filter((entry) => entry.match(listId))
  if (!matched.length) return '无'
  return matched.map(describeEntry).join(' ; ')
}

setLocatorDescriber(describeMatchingLocators)

const dumpRegistry = () => {
  if (!locators.length) return '（注册表为空）'
  const rows = locators.slice(-MAX_DUMP).map(describeEntry)
  const more = locators.length > MAX_DUMP ? ` ; …共 ${locators.length} 条` : ''
  return rows.join(' ; ') + more
}

/** On-screen lists win over hidden ones; then explicit priority; then newest. */
const isBetter = (a: LocatorEntry, b: LocatorEntry) => {
  const aActive = isActiveEntry(a)
  const bActive = isActiveEntry(b)
  if (aActive !== bActive) return aActive
  const aPriority = a.locator.priority ?? 0
  const bPriority = b.locator.priority ?? 0
  if (aPriority !== bPriority) return aPriority > bPriority
  return a.order > b.order
}

const findLocatorEntry = (listId: string): LocatorEntry | null => {
  let found: LocatorEntry | null = null
  for (const entry of locators) {
    if (!entry.match(listId)) continue
    if (!found || isBetter(entry, found)) found = entry
  }
  return found
}

const tryOpenList = async (listId: string, musicInfo: LX.Music.MusicInfo) => {
  const entry = openers.filter((item) => item.match(listId)).pop()
  if (!entry) {
    logLocateInfo(`没有可用的 opener（注册表内 opener=${openers.length}）key=${listId}`)
    return false
  }
  logLocateInfo(`尝试用 opener 重建列表 key=${listId}`)
  const result = await entry.open(listId, musicInfo)
  logLocateInfo(`opener 返回 ${result === false ? 'false（拒绝打开）' : 'true（已触发）'} key=${listId}`)
  return result !== false
}

/**
 * Locate the playing song: activate its list, switch to the owning nav page,
 * then scroll. Returns false (and toasts) when nothing knows the list.
 */
export const locatePlayingList = async (attempt = 0): Promise<boolean> => {
  const rawListId = playerState.playMusicInfo.listId
  const musicInfo = getPlayingMusicInfo()
  logLocateInfo(
    `── 长按定位开始 当前nav=${getActiveNavId()} listId=${rawListId ?? '<空>'} attempt=${attempt} ${describeSong(
      musicInfo
    )}`
  )

  if (!musicInfo) {
    logLocateFail('当前没有播放中的歌曲', `listId=${rawListId ?? '<空>'}`)
    if (attempt === 0) toast('无法定位当前歌曲所在的列表')
    return false
  }

  const listId = listKeyOf(rawListId) || LIST_IDS.DEFAULT
  const entry = findLocatorEntry(listId)
  logLocateInfo(
    `key=${listId} 匹配定位器=${describeMatchingLocators(listId)}${
      entry ? '' : '（无命中，继续看 opener）'
    }`
  )

  if (!entry) {
    if (attempt === 0 && (await tryOpenList(listId, musicInfo))) {
      logLocateInfo(`已请求重建列表，${REOPEN_DELAY}ms 后重试定位 key=${listId}`)
      setTimeout(() => {
        void locatePlayingList(1)
      }, REOPEN_DELAY)
      return true
    }
    // A freshly pushed screen may still be mounting: keep retrying silently.
    if (attempt > 0 && attempt < MAX_ATTEMPTS) {
      logLocateInfo(`第 ${attempt} 次重试：列表仍未注册，继续等待 key=${listId}`)
      setTimeout(() => {
        void locatePlayingList(attempt + 1)
      }, REOPEN_DELAY)
      return true
    }
    logLocateFail(
      attempt === 0 ? '没有 key 对应的定位器，也无法重建列表' : '重试后列表仍未注册',
      `key=${listId} attempt=${attempt} 当前注册表=${dumpRegistry()}`
    )
    if (attempt === 0) toast('无法定位当前歌曲所在的列表')
    return false
  }

  const { locator } = entry
  const navId = navIdOf(locator)
  logLocateInfo(`采用定位器 ${describeEntry(entry)}`)

  if (locator.activate) {
    let activated: boolean | void
    try {
      activated = locator.activate(musicInfo)
    } catch (error: any) {
      logLocateFail('activate 抛错', `key=${listId} ${error?.message ?? error}`)
      return false
    }
    logLocateInfo(
      `activate 返回 ${
        activated === false ? 'false（中止）' : activated === true ? 'true（已打开列表）' : 'undefined'
      } key=${listId}`
    )
    if (activated === false) {
      logLocateFail('activate 明确返回 false，放弃跳转', `key=${listId}`)
      return false
    }
    if (activated === true && attempt < MAX_ATTEMPTS) {
      /*
        The locator that matched could only open the list (fallback / overlay opener).
        Its real music list registers a stronger locator once mounted, so locate again
        instead of dispatching a no-op scroll — this is what used to need a second
        long-press before the list actually scrolled to the song.
      */
      if (navId && navId !== getActiveNavId()) {
        logLocateInfo(`切换导航 ${getActiveNavId()} → ${navId} key=${listId}`)
        setNavActiveId(navId)
      }
      logLocateInfo(`列表已打开，${REOPEN_DELAY}ms 后重新定位以滚动 key=${listId} attempt=${attempt + 1}`)
      setTimeout(() => {
        void locatePlayingList(attempt + 1)
      }, REOPEN_DELAY)
      return true
    }
  }

  if (navId && navId !== getActiveNavId()) {
    logLocateInfo(`切换导航 ${getActiveNavId()} → ${navId} key=${listId}`)
    setNavActiveId(navId)
  } else if (navId) {
    logLocateInfo(`导航已在目标页 ${navId}，无需切换 key=${listId}`)
  } else {
    logLocateInfo(`该定位器不挂导航页（压栈页面已在上层）key=${listId}`)
  }

  const delay = locator.delay ?? DEFAULT_DELAY
  logLocateInfo(`${delay}ms 后执行滚动 key=${listId}`)
  setTimeout(() => {
    const playing = getPlayingMusicInfo() ?? musicInfo
    let result: boolean | void
    try {
      result = locator.scroll(playing)
    } catch (error: any) {
      logLocateFail('scroll 抛错', `key=${listId} ${error?.message ?? error}`)
      return
    }
    if (result === false) {
      logLocateFail(
        '列表里没有这首歌或列表尚未加载完（scroll 返回 false）',
        `key=${listId} ${describeSong(playing)}`
      )
      return
    }
    if (result === true) {
      logLocateInfo(`✓ 定位成功 key=${listId} ${describeSong(playing)}`, true)
      return
    }
    logLocateInfo(`滚动已下发（页面未回报是否命中）key=${listId} ${describeSong(playing)}`, true)
  }, delay)
  return true
}

/**
 * Scroll as soon as the list really contains the song (lists pushed by an opener
 * usually mount before their data arrives).
 */
export const scrollWhenReady = (
  getList: () => Array<{ id: string }> | null | undefined,
  scrollTo: (info: LX.Music.MusicInfo) => void,
  info: LX.Music.MusicInfo,
  options?: { maxTries?: number; interval?: number }
): boolean | void => {
  const maxTries = options?.maxTries ?? 20
  const interval = options?.interval ?? 300
  const contains = () => !!getList()?.some((item) => item.id === info.id)

  if (contains()) {
    scrollTo(info)
    return true
  }

  let tries = 0
  const tick = () => {
    tries += 1
    if (contains()) {
      scrollTo(info)
      return
    }
    if (tries < maxTries) setTimeout(tick, interval)
  }
  setTimeout(tick, interval)
}

/** The nav page that currently owns the screen stack, used by inline list overlays. */
export const getActiveNavId = (): NAV_ID_Type => commonState.navActiveId
