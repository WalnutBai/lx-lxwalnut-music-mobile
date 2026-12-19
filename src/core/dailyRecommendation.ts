import { stringMd5 } from 'react-native-quick-md5'
import settingState from '@/store/setting/state'
import type { ListDetailInfo } from '@/store/songlist/state'
import { normalizeOnlineMusicInfo } from '@/utils'
import { sanitizeCookie } from '@/utils/cookie'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import txSongList from '@/utils/musicSdk/tx/songList'
import { getQQCookieValue, readQQCookie } from '@/utils/musicSdk/tx/qqCookie'
import { captureQQSession } from '@/utils/musicSdk/tx/qqSessionAccess'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'

const cookieKeys = {
  tx: 'common.tx_cookie',
  wy: 'common.wy_cookie',
  kg: 'common.kg_cookie',
} as const

export type DailyRecommendationPlatform = keyof typeof cookieKeys
export interface DailyRecommendation {
  playlistIds: string[]
  id?: string
  detail?: ListDetailInfo
  songs: LX.Music.MusicInfoOnline[]
}

const empty = (): DailyRecommendation => ({ playlistIds: [], songs: [] })

export const getRecommendationDayKey = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')

export const getRecommendationAccountKey = (platform: DailyRecommendationPlatform) => {
  const cookie = sanitizeCookie(settingState.setting[cookieKeys[platform]])
  if (!cookie) return ''
  if (platform === 'tx') {
    const { kind, musicid } = readQQCookie(cookie)
    return stringMd5(`tx:${kind}:${musicid || cookie}`)
  }

  const id =
    platform === 'kg'
      ? getQQCookieValue(cookie, 'userid') || getQQCookieValue(cookie, 'KugooID')
      : getQQCookieValue(cookie, 'userId') || getQQCookieValue(cookie, 'uid')
  return stringMd5(`${platform}:${id && id !== '0' ? id : cookie}`)
}

interface DailyCacheEntry {
  account: string
  accountVersion: number
  day: string
  preload?: DailyRecommendation
  preloadFlight?: Promise<DailyRecommendation>
  detail?: DailyRecommendation
  detailFlight?: Promise<DailyRecommendation>
}

const entries = new Map<DailyRecommendationPlatform, DailyCacheEntry>()
const qqCandidateListeners = new Set<() => void>()
let listening = false

export const subscribeQQDailyCandidates = (listener: () => void) => {
  qqCandidateListeners.add(listener)
  return () => {
    qqCandidateListeners.delete(listener)
  }
}

const notifyQQCandidates = () => {
  for (const listener of qqCandidateListeners) listener()
}

const getAccountVersion = (source: DailyRecommendationPlatform) =>
  source === 'tx' ? captureQQSession().accountVersion : 0

export const getRecommendationSessionKey = (source: DailyRecommendationPlatform) => {
  const account = getRecommendationAccountKey(source)
  return account ? `${account}:${getAccountVersion(source)}` : ''
}

const isSameAccount = (source: DailyRecommendationPlatform, entry: DailyCacheEntry) =>
  getRecommendationAccountKey(source) === entry.account &&
  getAccountVersion(source) === entry.accountVersion

const getEntry = (platform: DailyRecommendationPlatform) => {
  if (!listening) {
    listening = true
    global.state_event.on('configUpdated', (keys: Array<keyof LX.AppSetting>) => {
      for (const [source, entry] of entries) {
        if (keys.includes(cookieKeys[source]) && !isSameAccount(source, entry)) {
          entries.delete(source)
          if (source === 'tx') notifyQQCandidates()
        }
      }
    })
  }
  const day = getRecommendationDayKey()
  let entry = entries.get(platform)
  if (entry?.day === day && isSameAccount(platform, entry)) return entry
  const hadCandidates = !!entry?.preload
  entry = {
    account: getRecommendationAccountKey(platform),
    accountVersion: getAccountVersion(platform),
    day,
  }
  entries.set(platform, entry)
  if (platform === 'tx' && hadCandidates) notifyQQCandidates()
  return entry
}

const isCurrent = (platform: DailyRecommendationPlatform, entry: DailyCacheEntry) =>
  entries.get(platform) === entry &&
  isSameAccount(platform, entry) &&
  entry.day === getRecommendationDayKey()

export const getQQDailyCandidatesSnapshot = () => {
  const entry = entries.get('tx')
  if (entry && isCurrent('tx', entry)) return entry.preload
}

interface RequestOptions {
  force?: boolean
}

export const preloadDailyRecommendation = (
  platform: DailyRecommendationPlatform,
  { force }: RequestOptions = {}
): Promise<DailyRecommendation> => {
  const entry = getEntry(platform)
  if (entry.preloadFlight) return entry.preloadFlight
  if (entry.preload && !force) return Promise.resolve(entry.preload)
  if (force) {
    entry.detail = undefined
    entry.detailFlight = undefined
  }

  const cookie = sanitizeCookie(settingState.setting[cookieKeys[platform]])
  const load = async (): Promise<DailyRecommendation> => {
    if (!entry.account && platform !== 'kg') return empty()
    if (platform === 'tx') {
      const playlistIds: string[] = await txDailyRec.findDailyPlaylistCardId()
      return { playlistIds, songs: [] }
    }
    const result =
      platform === 'wy'
        ? (await wyDailyRec.getList(cookie))?.list
        : await kgDailyRec.getRecommendSongs()
    return { playlistIds: [], songs: result ?? [] }
  }
  const flight = load()
    .then((result) => {
      if (!isCurrent(platform, entry)) return empty()
      entry.preload = result
      if (platform === 'tx') notifyQQCandidates()
      return result
    })
    .catch((error) => {
      if (!isCurrent(platform, entry) || !entry.account) return empty()
      throw error
    })
    .finally(() => {
      entry.preloadFlight = undefined
    })
  entry.preloadFlight = flight
  return flight
}

export const getDailyRecommendation = (
  platform: DailyRecommendationPlatform,
  options: RequestOptions = {}
): Promise<DailyRecommendation> => {
  if (platform !== 'tx') return preloadDailyRecommendation(platform, options)
  const entry = getEntry(platform)
  if (entry.detailFlight) return entry.detailFlight
  if (entry.detail && !options.force) return Promise.resolve(entry.detail)
  const preload = preloadDailyRecommendation(platform, options)
  const detailIsCurrent = () => isCurrent(platform, entry) && entry.detailFlight === flight
  const flight: Promise<DailyRecommendation> = preload
    .then(async ({ playlistIds }) => {
      let hadError = false
      for (const id of playlistIds) {
        if (!detailIsCurrent()) return empty()
        try {
          const detail = await txSongList.getListDetail(id, 1)
          if (!detailIsCurrent()) return empty()
          const title = detail?.info?.name?.trim()
          if (title && !/每日\s*30\s*首|每日推荐|今日私享/.test(title)) continue
          const list = normalizeOnlineMusicInfo<LX.Music.MusicInfoOnline>(detail?.list ?? [])
          if (!list.length) continue
          const result: DailyRecommendation = {
            id,
            playlistIds,
            detail: {
              id,
              list,
              source: 'tx',
              info: detail.info ?? {},
              total: list.length,
              page: 1,
              limit: 30,
              maxPage: Math.ceil(list.length / 30),
              key: null,
            },
            songs: list.slice(0, 30),
          }
          entry.detail = result
          return result
        } catch {
          hadError = true
        }
      }
      const result = { playlistIds, songs: [] }
      if (!hadError && detailIsCurrent()) entry.detail = result
      return result
    })
    .finally(() => {
      if (entry.detailFlight === flight) entry.detailFlight = undefined
    })
  entry.detailFlight = flight
  return flight
}
