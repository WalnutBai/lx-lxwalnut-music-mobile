import musicSdk, { findMusic } from '@/utils/musicSdk'
import {
  // getOtherSource as getOtherSourceFromStore,
  // saveOtherSource as saveOtherSourceFromStore,
  getMusicUrl as getStoreMusicUrl,
  getPlayerLyric,
  getLyric as getStoreLyric,
} from '@/utils/data'
import { langS2T, toNewMusicInfo, toOldMusicInfo } from '@/utils'
import { assertApiSupport } from '@/utils/tools'
import settingState from '@/store/setting/state'

import { requestMsg } from '@/utils/message'
import BackgroundTimer from 'react-native-background-timer'
import { apis } from '@/utils/musicSdk/api-source'

import { log } from '@/utils/log'
import { state as userApiState } from '@/store/userApi'
import { getLogFilter } from '@/utils/debugLog'
import { validateAudioUrl } from '@/core/music/urlValidator'
import {
  getConfiguredUserApiId,
  getUserApiAdapterById,
  setUserApi,
  waitUserApiSourceReady,
} from '@/core/userApi'
import { isQmcRef, qmcRequestContextOf, resolvePlayableUrl } from '@/core/qmc'
import { toQmcRefResolved } from '@/core/qmc/ekeyResolver'

const getOtherSourcePromises = new Map()
export const existTimeExp = /\[\d{1,2}:.*\d{1,4}\]/

const LYRIC_LINE_SPLIT_RE = /\r\n|\n|\r/

export const NO_LYRIC_ERROR_MESSAGE = 'no-lyric'
const LYRIC_TIME_TAG_EXP = /\[\d{1,3}(?::\d{1,3}){0,2}(?:\.\d{1,4})?\]/
const LYRIC_TIME_TAG_ALL_EXP = /\[\d{1,3}(?::\d{1,3}){0,2}(?:\.\d{1,4})?\]/g
const LYRIC_TIME_TAG_PARTS_EXP = /^\[(\d{1,3})(?::(\d{1,3}))?(?::(\d{1,3}))?(?:\.(\d{1,4}))?\]$/
const PURE_MUSIC_HINT_RE =
  /纯音乐|純音樂|请欣赏|請欣賞|请您欣赏|請您欣賞|没有填词|沒有填詞|instrumental/i
const PLACEHOLDER_LYRIC_TIME = '[00:00.000]'

const PURE_MUSIC_LYRIC_TEXT = '纯音乐，请欣赏'
export const PURE_MUSIC_LYRIC = `${PLACEHOLDER_LYRIC_TIME}${PURE_MUSIC_LYRIC_TEXT}`

export const normalizeLyricTimeTags = (lyric?: string | null): string => {
  const text = lyric ?? ''
  if (!text.includes('[')) return text
  return text.replace(LYRIC_TIME_TAG_ALL_EXP, (tag) => {
    const parts = LYRIC_TIME_TAG_PARTS_EXP.exec(tag)
    if (!parts) return tag
    const [, first, second, third, fraction] = parts
    if (second == null) return tag
    if (fraction != null) return tag
    const minutes = first.padStart(2, '0')
    const seconds = second.padStart(2, '0')
    if (third != null) return `[${minutes}:${seconds}.${third}]`
    return `[${minutes}:${seconds}.000]`
  })
}

const getVisibleTimedLineTexts = (lyric?: string | null): string[] => {
  if (!lyric) return []
  return lyric
    .split(LYRIC_LINE_SPLIT_RE)
    .map((line) => {
      if (!LYRIC_TIME_TAG_EXP.test(line)) return ''
      return line.replace(LYRIC_TIME_TAG_ALL_EXP, '').trim()
    })
    .filter(Boolean)
}

export const hasVisibleTimedLyric = (lyric?: string | null): boolean =>
  getVisibleTimedLineTexts(lyric).length > 0

export const getLyricPlainLines = (lyric?: string | null): string[] => {
  if (!lyric) return []
  return lyric
    .split(LYRIC_LINE_SPLIT_RE)
    .map((line) => line.replace(/\[[^\]]*\]/g, '').trim())
    .filter(Boolean)
}

export const hasUsableLyricText = (lyric?: string | null): boolean =>
  getLyricPlainLines(lyric).length > 0

const formatLyricTimeTag = (timeMs: number): string => {
  const totalSeconds = Math.max(0, Math.floor(timeMs / 1000))
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0')
  const seconds = String(totalSeconds % 60).padStart(2, '0')
  const milliseconds = String(Math.max(0, Math.floor(timeMs % 1000))).padStart(3, '0')
  return `[${minutes}:${seconds}.${milliseconds}]`
}

export const buildUntimedLyric = (lyric: string, durationMs: number): string => {
  const lines = getLyricPlainLines(lyric)
  if (!lines.length) return PURE_MUSIC_LYRIC
  const totalDuration = durationMs > 0 ? durationMs : lines.length * 4000
  const step = Math.max(1200, Math.floor((totalDuration * 0.92) / lines.length))
  return lines.map((text, index) => `${formatLyricTimeTag(index * step)}${text}`).join('\n')
}

const isPureMusicOnlyLyric = (lyric?: string | null): boolean => {
  const texts = getVisibleTimedLineTexts(lyric)
  return texts.length === 1 && PURE_MUSIC_HINT_RE.test(texts[0])
}

export const normalizeLyricText = (lyric?: string | null, tlyric?: string | null): string => {
  const fixedLyric = normalizeLyricTimeTags(lyric)
  if (hasVisibleTimedLyric(normalizeLyricTimeTags(tlyric))) return fixedLyric
  if (!fixedLyric.trim()) return PURE_MUSIC_LYRIC
  if (hasVisibleTimedLyric(fixedLyric)) {
    return isPureMusicOnlyLyric(fixedLyric) ? PURE_MUSIC_LYRIC : fixedLyric
  }
  const plainLines = getLyricPlainLines(fixedLyric)
  if (!plainLines.length) return PURE_MUSIC_LYRIC
  const pureMusicLine = plainLines.find((line) => PURE_MUSIC_HINT_RE.test(line))
  if (pureMusicLine) return `${PLACEHOLDER_LYRIC_TIME}${pureMusicLine}`
  return fixedLyric
}

const isPureMusicLyricText = (lyric?: string | null): boolean =>
  !!lyric && PURE_MUSIC_HINT_RE.test(lyric)

const withPureMusicTimedFallback = <T extends { lyric?: string | null }>(lyricInfo: T): T => {
  if (existTimeExp.test(lyricInfo.lyric ?? '') || !isPureMusicLyricText(lyricInfo.lyric))
    return lyricInfo
  return { ...lyricInfo, lyric: normalizeLyricText(lyricInfo.lyric) }
}

export const logLyricInfo = (
  stage: string,
  musicInfo: { name?: string | null; singer?: string | null; source?: string | null; id?: string },
  lyricInfo: {
    lyric?: string | null
    tlyric?: string | null
    rlyric?: string | null
    lxlyric?: string | null
  }
) => {
  if (!getLogFilter('lyric')) return
  const lyric = lyricInfo.lyric ?? ''
  const lineCount = lyric ? lyric.split(/\r\n|\n|\r/).length : 0
  console.log(
    `[LYRIC][parse] ${stage} | source=${musicInfo.source ?? '-'} id=${musicInfo.id ?? '-'} | ${musicInfo.name ?? '-'} - ${musicInfo.singer ?? '-'} | lines=${lineCount} visible_timed_lines=${hasVisibleTimedLyric(lyric)}`
  )
  console.log(`[LYRIC][parse] ${stage} lyric:\n${lyric || '(empty)'}`)
  if (lyricInfo.tlyric) console.log(`[LYRIC][parse] ${stage} tlyric:\n${lyricInfo.tlyric}`)
  if (lyricInfo.rlyric) console.log(`[LYRIC][parse] ${stage} rlyric:\n${lyricInfo.rlyric}`)
  if (lyricInfo.lxlyric) console.log(`[LYRIC][parse] ${stage} lxlyric:\n${lyricInfo.lxlyric}`)
}
const otherSourceCache = new Map<
  LX.Music.MusicInfo | LX.Download.ListItem,
  LX.Music.MusicInfoOnline[]
>()

const cleanFileName = (name: string): string => {
  if (!name) return name
  let cleaned = name
    .replace(/\s*\(cover\)\s*/gi, ' ')
    .replace(/\s*\(MP3_\d+K\)\s*/gi, ' ')
    .replace(/\s*\(\d+K\)\s*/gi, ' ')
    .replace(/\s*\(HQ\)\s*/gi, ' ')
    .replace(/\s*\(SQ\)\s*/gi, ' ')
    .replace(/\s*\(无损\)\s*/gi, ' ')
    .replace(/\s*\(高清\)\s*/gi, ' ')
    .replace(/\s*\(原版\)\s*/gi, ' ')
    .replace(/\s*\(纯人声\)\s*/gi, ' ')
    .replace(/\s*\(伴奏\)\s*/gi, ' ')
    .replace(/\s*\(instrumental\)\s*/gi, ' ')
    .replace(/\s*\(live\)\s*/gi, ' ')
    .replace(/\s*\(remix\)\s*/gi, ' ')
    .replace(/\s*\(edit\)\s*/gi, ' ')
    .replace(/\s*\(radio\)\s*/gi, ' ')
    .replace(/\s*-\s*Remastered\s*/gi, ' ')
    .replace(/\s*-\s*Remix\s*/gi, ' ')
    .replace(/\s*-\s*Live\s*/gi, ' ')
    .replace(/\s*-\s*Acoustic\s*/gi, ' ')
    .replace(/\s+\d{4}\s*/g, ' ')
    .replace(/\s*\[\d+\]\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || name
}

export const getOtherSource = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false
): Promise<LX.Music.MusicInfoOnline[]> => {
  const originalName = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.name : musicInfo.name
  const originalSinger =
    'progress' in musicInfo ? musicInfo.metadata.musicInfo.singer : musicInfo.singer

  const cleanedName = cleanFileName(originalName)
  const cleanedSinger = cleanFileName(originalSinger)

  if (otherSourceCache.has(musicInfo)) {
    const cachedResult = otherSourceCache.get(musicInfo)!
    return cachedResult
  }
  let key: string
  let searchMusicInfo: {
    name: string
    singer: string
    source: string
    albumName: string
    interval: string
  }
  if ('progress' in musicInfo) {
    key = `local_${musicInfo.id}`
    searchMusicInfo = {
      name: cleanedName,
      singer: cleanedSinger,
      source: musicInfo.metadata.musicInfo.source,
      albumName: musicInfo.metadata.musicInfo.meta.albumName,
      interval: musicInfo.metadata.musicInfo.interval ?? '',
    }
  } else {
    key = musicInfo.id?.startsWith(`${musicInfo.source}_`)
      ? musicInfo.id
      : `${musicInfo.source}_${musicInfo.id}`
    searchMusicInfo = {
      name: cleanedName,
      singer: cleanedSinger,
      source: musicInfo.source,
      albumName: musicInfo.meta.albumName,
      interval: musicInfo.interval ?? '',
    }
  }

  if (getOtherSourcePromises.has(key)) {
    return getOtherSourcePromises.get(key)
  }

  const promise = new Promise<LX.Music.MusicInfoOnline[]>((resolve, reject) => {
    let timeout: null | number = BackgroundTimer.setTimeout(() => {
      timeout = null
      reject(new Error('find music timeout'))
    }, 12_000)
    findMusic(searchMusicInfo)
      .then((otherSource) => {
        if (otherSourceCache.size > 10) {
          otherSourceCache.clear()
        }

        const source = otherSource.map(toNewMusicInfo) as LX.Music.MusicInfoOnline[]
        otherSourceCache.set(musicInfo, source)

        if (source.length > 0) {
          source.forEach((item, index) => {})
        }

        resolve(source)
      })
      .catch((err) => {
        reject(err)
      })
      .finally(() => {
        if (timeout) BackgroundTimer.clearTimeout(timeout)
      })
  })
    .then((otherSource) => {
      return otherSource
    })
    .finally(() => {
      if (getOtherSourcePromises.has(key)) {
        getOtherSourcePromises.delete(key)
      }
    })
  getOtherSourcePromises.set(key, promise)
  return promise
}

export const buildLyricInfo = async (
  lyricInfo: MakeOptional<LX.Player.LyricInfo, 'rawlrcInfo'>
): Promise<LX.Player.LyricInfo> => {
  if (!settingState.setting['player.isS2t']) {
    // @ts-expect-error
    if (lyricInfo.rawlrcInfo) return lyricInfo
    return { ...lyricInfo, rawlrcInfo: { ...lyricInfo } }
  }

  if (settingState.setting['player.isS2t']) {
    const tasks = [
      lyricInfo.lyric ? langS2T(lyricInfo.lyric) : Promise.resolve(''),
      lyricInfo.tlyric ? langS2T(lyricInfo.tlyric) : Promise.resolve(''),
      lyricInfo.rlyric ? langS2T(lyricInfo.rlyric) : Promise.resolve(''),
      lyricInfo.lxlyric ? langS2T(lyricInfo.lxlyric) : Promise.resolve(''),
    ]
    if (lyricInfo.rawlrcInfo) {
      tasks.push(lyricInfo.lyric ? langS2T(lyricInfo.lyric) : Promise.resolve(''))
      tasks.push(lyricInfo.tlyric ? langS2T(lyricInfo.tlyric) : Promise.resolve(''))
      tasks.push(lyricInfo.rlyric ? langS2T(lyricInfo.rlyric) : Promise.resolve(''))
      tasks.push(lyricInfo.lxlyric ? langS2T(lyricInfo.lxlyric) : Promise.resolve(''))
    }
    return Promise.all(tasks).then(
      ([lyric, tlyric, rlyric, lxlyric, lyric_raw, tlyric_raw, rlyric_raw, lxlyric_raw]) => {
        const rawlrcInfo = lyric_raw
          ? {
              lyric: lyric_raw,
              tlyric: tlyric_raw,
              rlyric: rlyric_raw,
              lxlyric: lxlyric_raw,
            }
          : {
              lyric,
              tlyric,
              rlyric,
              lxlyric,
            }
        return {
          lyric,
          tlyric,
          rlyric,
          lxlyric,
          rawlrcInfo,
        }
      }
    )
  }

  // @ts-expect-error
  return lyricInfo.rawlrcInfo ? lyricInfo : { ...lyricInfo, rawlrcInfo: { ...lyricInfo } }
}

export const getCachedLyricInfo = async (
  musicInfo: LX.Music.MusicInfo
): Promise<MakeOptional<LX.Player.LyricInfo, 'rawlrcInfo'> | null> => {
  const playerLyricInfo = await getPlayerLyric(musicInfo)
  if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
    return playerLyricInfo
  }

  let lrcInfo = await getStoreLyric(musicInfo)
  // lrcInfo = {}
  if (existTimeExp.test(lrcInfo.lyric) && lrcInfo.tlyric != null) {
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // } else if (musicInfo.lrc.startsWith('[id:$00000000]')) {
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // }

    //     case 'kg':
    //     case 'kw':
    //     case 'mg':
    //       break
    //     default:
    if (lrcInfo.rlyric == null) {
      if (!['wy', 'kg'].includes(musicInfo.source)) return lrcInfo
    } else return lrcInfo
  }
  return null
}

export const getOnlineOtherSourceMusicUrlByLocal = async (
  musicInfo: LX.Music.MusicInfoLocal,
  isRefresh: boolean
): Promise<{
  url: string
  quality: LX.Quality
  isFromCache: boolean
}> => {
  if (!(await global.lx.apiInitPromise[0])) throw new Error('source init failed')

  const quality = '128k'

  const cachedUrl = await getStoreMusicUrl(musicInfo, quality)
  if (cachedUrl && !isRefresh) return { url: cachedUrl, quality, isFromCache: true }

  let reqPromise
  try {
    reqPromise = apis('local').getMusicUrl(toOldMusicInfo(musicInfo), null).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise.then(({ url }: { url: string }) => {
    return { url, quality, isFromCache: false }
  })
}

export const getOnlineOtherSourceLyricByLocal = async (
  musicInfo: LX.Music.MusicInfoLocal,
  isRefresh: boolean
): Promise<{
  lyricInfo: LX.Music.LyricInfo
  isFromCache: boolean
}> => {
  if (!(await global.lx.apiInitPromise[0])) {
    throw new Error('source init failed')
  }

  const lyricInfo = await getCachedLyricInfo(musicInfo)
  if (lyricInfo && !isRefresh) {
    return { lyricInfo, isFromCache: true }
  }

  const cleanedName = cleanFileName(musicInfo.name)
  const cleanedSinger = cleanFileName(musicInfo.singer)

  const oldMusicInfo = toOldMusicInfo({
    ...musicInfo,
    name: cleanedName,
    singer: cleanedSinger,
  })

  let reqPromise
  try {
    reqPromise = apis('local').getLyric(oldMusicInfo).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise
    .then((lyricInfo: LX.Music.LyricInfo) => {
      return { lyricInfo, isFromCache: false }
    })
    .catch((err) => {
      throw err
    })
}

export const getOnlineOtherSourcePicByLocal = async (
  musicInfo: LX.Music.MusicInfoLocal
): Promise<{
  url: string
}> => {
  if (!(await global.lx.apiInitPromise[0])) {
    throw new Error('source init failed')
  }

  const cleanedName = cleanFileName(musicInfo.name)
  const cleanedSinger = cleanFileName(musicInfo.singer)

  const oldMusicInfo = toOldMusicInfo({
    ...musicInfo,
    name: cleanedName,
    singer: cleanedSinger,
  })

  let reqPromise
  try {
    reqPromise = apis('local').getPic(oldMusicInfo).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }

  return reqPromise
    .then((url: string) => {
      return { url }
    })
    .catch((err) => {
      throw err
    })
}

export const TRY_QUALITYS_LIST = ['master', 'atmos_plus', 'atmos', 'hires', 'flac', '320k'] as const
export const QUALITY_RANK: readonly LX.Quality[] = [
  'master',
  'atmos_plus',
  'atmos',
  'hires',
  'flac',
  '320k',
  '192k',
  '128k',
]
type QualitySettingKind = 'play' | 'download'

export const getAvailableQualityKeys = (musicInfo: LX.Music.MusicInfoOnline): LX.Quality[] => {
  const keys = Object.keys(musicInfo.meta?._qualitys ?? {}) as LX.Quality[]
  if (keys.length > 0) return keys
  if (musicInfo.source === 'qs') return ['320k', '128k']
  return keys
}

export const getPreferredQuality = (
  source: LX.OnlineSource,
  kind: QualitySettingKind = 'play'
): LX.Quality => {
  if (kind === 'download') {
    if (settingState.setting['download.qualityMode'] === 'platform') {
      return (
        settingState.setting['download.qualityBySource'][source] ??
        settingState.setting['download.quality']
      )
    }
    return settingState.setting['download.quality']
  }
  if (settingState.setting['player.playQualityMode'] === 'platform') {
    return (
      settingState.setting['player.playQualityBySource'][source] ??
      settingState.setting['player.playQuality']
    )
  }
  return settingState.setting['player.playQuality']
}

let lastLoggedQualitySelection = ''

export const resetQualitySelectionDedup = () => {
  lastLoggedQualitySelection = ''
}

export const getPlayQuality = (
  preferredQuality: LX.Quality,
  musicInfo: LX.Music.MusicInfoOnline,
  silent = false
): LX.Quality => {
  const availableQualities = musicInfo.meta._qualitys ?? {}

  const validPreferredQuality = QUALITY_RANK.includes(preferredQuality) ? preferredQuality : '128k'

  const startIndex = QUALITY_RANK.indexOf(validPreferredQuality)

  const searchIndex = startIndex === -1 ? 0 : startIndex
  for (let i = searchIndex; i < QUALITY_RANK.length; i++) {
    const quality = QUALITY_RANK[i]
    if (availableQualities[quality]) {
      if (!silent && getLogFilter('player_quality')) {
        const msg = `preferred=${preferredQuality} -> actual=${quality}`
        if (msg !== lastLoggedQualitySelection) {
          lastLoggedQualitySelection = msg
          console.log(`QUALITY_SELECT ${msg}`)
        }
      }
      return quality
    }
  }

  if (!silent && getLogFilter('player_quality')) {
    const msg = `preferred=${preferredQuality} -> fallback=128k`
    if (msg !== lastLoggedQualitySelection) {
      lastLoggedQualitySelection = msg
      console.log(`QUALITY_SELECT ${msg}`)
    }
  }
  return '128k'
}

export const getOnlineOtherSourceMusicUrl = async ({
  musicInfos,
  quality,
  onToggleSource,
  isRefresh,
  retryedSource = [],
}: {
  musicInfos: LX.Music.MusicInfoOnline[]
  quality?: LX.Quality
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  qualityDeclared: boolean
  isFromCache: boolean
}> => {
  if (!(await global.lx.apiInitPromise[0])) {
    throw new Error('source init failed')
  }

  const musicName = musicInfos[0]?.name || '未知歌曲'
  const musicSinger = musicInfos[0]?.singer || '未知歌手'

  const filterStr = (str: string) =>
    typeof str == 'string'
      ? str.replace(/\s|'|\.|,|，|&|"|、|\(|\)|（|）|`|~|-|<|>|\||\/|\]|\[|!|！/g, '').toLowerCase()
      : ''
  const originalName = filterStr(musicName)
  const originalSinger = filterStr(musicSinger)

  let musicInfo: LX.Music.MusicInfoOnline | null = null
  let itemQuality: LX.Quality | null = null
  let tryCount = 0

  while ((musicInfo = musicInfos.shift()!)) {
    tryCount++

    if (retryedSource.includes(musicInfo.source)) {
      continue
    }

    const candidateName = filterStr(musicInfo.name || '')
    const candidateSinger = filterStr(musicInfo.singer || '')
    const nameMatch =
      originalName &&
      candidateName &&
      (originalName.includes(candidateName) || candidateName.includes(originalName))
    const singerMatch =
      originalSinger &&
      candidateSinger &&
      (originalSinger.includes(candidateSinger) || candidateSinger.includes(originalSinger))

    if (!nameMatch || !singerMatch) {
      console.log(
        `[PLAYER][source_check] skip source=${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}" | name_match=${nameMatch} singer_match=${singerMatch}`
      )
      continue
    }

    console.log(
      `[PLAYER][source_check] matched source=${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}"`
    )

    retryedSource.push(musicInfo.source)

    if (!assertApiSupport(musicInfo.source)) {
      continue
    }

    const preferredQuality = quality ?? getPreferredQuality(musicInfo.source)
    itemQuality = getPlayQuality(preferredQuality, musicInfo)

    if (preferredQuality !== itemQuality) {
    }

    onToggleSource(musicInfo)
    break
  }

  if (!musicInfo) {
    throw new Error(global.i18n.t('toggle_source_failed'))
  }

  if (!itemQuality) {
    throw new Error(global.i18n.t('toggle_source_failed'))
  }

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']

  const cachedUrl = await getStoreMusicUrl(musicInfo, itemQuality)
  // AM 一律走本地解密缓存（getLinglanAmPlayUrl 内部命中缓存），
  // 避免命中旧版本缓存下来的 https m3u8/m4p 导致无法播放。
  if (musicInfo.source !== 'am' && cachedUrl && !isRefresh && enableCacheValidation) {
    return {
      url: cachedUrl,
      musicInfo,
      quality: itemQuality,
      qualityDeclared: false,
      isFromCache: true,
    }
  }

  const tryGetMusicUrlWithFallback = async (
    qualities: LX.Quality[]
  ): Promise<{ url: string; type: LX.Quality; isQualityFallback?: boolean }> => {
    if (qualities.length === 0) {
      throw new Error('no available quality')
    }

    const currentQuality = qualities[0]

    let reqPromise
    try {
      reqPromise = musicSdk[musicInfo.source].getMusicUrl(
        toOldMusicInfo(musicInfo),
        currentQuality
      ).promise
    } catch (err: any) {
      reqPromise = Promise.reject(err)
    }

    return reqPromise
      .then(async (result: { url: string; type: LX.Quality; isQualityFallback?: boolean }) => {
        if (!result.url || result.url.length < 10) return result
        const url = await toQmcRefResolved(result as any, musicInfo)
        if (url !== result.url) {
          console.log(
            `[QMC] 命中加密音质 format=${(result as any).format || 'unknown'} action=use_local_stream`
          )
        }
        return url === result.url ? result : { ...result, url }
      })
      .catch((err: any) => {
        if (err.message == requestMsg.tooManyRequests) {
          throw err
        }

        if (qualities.length > 1) {
          return tryGetMusicUrlWithFallback(qualities.slice(1))
        }

        throw err
      })
  }

  const availableQualities = getAvailableQualityKeys(musicInfo)
  const sortedQualities = availableQualities
    .filter((q) => QUALITY_RANK.includes(q))
    .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))

  const startIndex = sortedQualities.indexOf(itemQuality)
  const fallbackQualities = startIndex >= 0 ? sortedQualities.slice(startIndex) : sortedQualities

  return tryGetMusicUrlWithFallback(fallbackQualities).then(
    async ({ url, type, isQualityFallback }) => {
      const playable = isQmcRef(url)
        ? await resolvePlayableUrl(url, qmcRequestContextOf(musicInfo.source))
        : url
      return {
        musicInfo,
        url: playable || url,
        quality: type,
        qualityDeclared: isQualityFallback !== true && QUALITY_RANK.includes(type),
        isFromCache: false,
      }
    }
  )
}

const getUserDefinedSourceList = (
  excludeSourceId?: string,
  platform?: LX.OnlineSource
): Array<{ id: string; name: string }> => {
  const currentSource = platform
    ? getConfiguredUserApiId(platform)
    : settingState.setting['common.apiSource']
  return userApiState.list
    .filter((api) => api.id !== excludeSourceId && api.id !== currentSource)
    .map((api) => ({ id: api.id, name: api.name }))
}

export const tryUserDefinedSourceToggle = async ({
  musicInfo,
  isRefresh,
  maxRetry,
  onToggleSource,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  isRefresh: boolean
  maxRetry: number
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  qualityDeclared: boolean
  isFromCache: boolean
}> => {
  const preferredQuality = getPreferredQuality(musicInfo.source)
  const sourceList = getUserDefinedSourceList(undefined, musicInfo.source)

  console.log(
    '[PLAYER][quality_strategy] switch_source current_source=',
    musicInfo.source,
    '| api_source=',
    getConfiguredUserApiId(musicInfo.source)
  )
  console.log(
    '[PLAYER][quality_strategy] switch_source available_plugins=',
    sourceList.map((source) => `${source.name}(${source.id})`).join(', ') || 'none'
  )
  console.log('PLAY_STRATEGY SWITCH_SOURCE event=start max_attempts=', maxRetry)

  let triedCount = 0
  const PLUGIN_TIMEOUT_MS = 8000

  const tryWithApiSource = async (
    apiSourceId: string
  ): Promise<{ url: string; type: LX.Quality; isQualityFallback?: boolean } | null> => {
    try {
      if (!/^user_api/.test(apiSourceId)) {
        console.log(
          `[PLAYER][quality_strategy] switch_source skip_non_plugin id=${apiSourceId} reason=platform_switch_belongs_to_togglePlatform`
        )
        return null
      }
      await setUserApi(apiSourceId)
      const adapter = getUserApiAdapterById(apiSourceId, musicInfo.source)
      if (!adapter?.getMusicUrl) return null
      const result = await adapter.getMusicUrl(toOldMusicInfo(musicInfo), preferredQuality).promise
      if (!result.url) return null
      const ref = await toQmcRefResolved(result as any, musicInfo)
      if (ref === result.url) return result
      console.log(
        `[QMC] 切源命中加密音质 format=${(result as any).format || 'unknown'} action=use_local_stream`
      )
      const playable = await resolvePlayableUrl(ref, qmcRequestContextOf(musicInfo.source))
      return { ...result, url: playable || ref }
    } catch (err: unknown) {
      console.log(
        `[PLAYER][quality_strategy] switch_source get_music_url_error: ${err instanceof Error ? err.message : String(err)}`
      )
      return null
    }
  }

  const tryWithApiSourceWithTimeout = async (
    apiSourceId: string
  ): Promise<{ url: string; type: LX.Quality; isQualityFallback?: boolean } | null> => {
    const timeout = new Promise<null>((resolve) =>
      setTimeout(() => resolve(null), PLUGIN_TIMEOUT_MS)
    )
    return Promise.race([tryWithApiSource(apiSourceId), timeout])
  }

  for (const source of sourceList) {
    if (triedCount >= maxRetry) break
    if (global.lx.isPlayedStop) break

    triedCount++
    console.log(
      `[PLAYER][quality_strategy] switch_source attempt=${triedCount} plugin="${source.name}" (${source.id})`
    )

    try {
      const result = await tryWithApiSourceWithTimeout(source.id)

      if (result?.url) {
        console.log(
          `PLAY_STRATEGY SWITCH_SOURCE event=url_returned source=${source.name} action=validate`
        )
        const { valid, actualQuality, qualityConfidence } = await validateAudioUrl(
          result.url,
          preferredQuality,
          musicInfo.meta._qualitys,
          (msg) => console.log(`URL_VALIDATE ${msg}`),
          { source: musicInfo.source }
        )
        if (!valid) {
          console.log(
            `PLAY_STRATEGY SWITCH_SOURCE event=url_unplayable source=${source.name} action=next`
          )
          continue
        }
        const confirmedQuality =
          qualityConfidence === 'confirmed' &&
          actualQuality &&
          QUALITY_RANK.includes(actualQuality as LX.Quality)
            ? (actualQuality as LX.Quality)
            : null
        const declaredQuality =
          result.isQualityFallback !== true && QUALITY_RANK.includes(result.type)
            ? result.type
            : null
        console.log(`PLAY_STRATEGY SWITCH_SOURCE event=succeeded`)
        console.log(
          `PLAY_STRATEGY SWITCH_SOURCE event=selected source=${source.name} source_id=${source.id}`
        )
        onToggleSource(musicInfo)
        return {
          url: result.url,
          musicInfo,
          quality: confirmedQuality ?? declaredQuality ?? preferredQuality,
          qualityDeclared: confirmedQuality != null || declaredQuality != null,
          isFromCache: false,
        }
      }
      console.log(
        `PLAY_STRATEGY SWITCH_SOURCE event=timeout_or_empty source=${source.name} action=next`
      )
    } catch (err: unknown) {
      console.log(
        `[PLAYER][quality_strategy] switch_source request_failed plugin="${source.name}": ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  throw new Error(global.i18n.t('toggle_source_failed'))
}

const MAIN_PROCESS_TIMEOUT_DEFAULT_SEC = 8
// 汽水 hi_res/spatial 是 CENC 加密档：取流 Promise 内部要下载密文（20s 超时）+ 本地解密，
// 真机上可能远超默认的 8s。若仍套 8s 外层超时，会在解密完成前抛错并触发自动降级播放。
// 下载层已有独立超时，故这里对 qs 放宽到足够长，避免误伤加密档。
const QS_MAIN_PROCESS_TIMEOUT_SEC = 120
// JOOX 取流要串行两次请求：歌曲页拿 songmid，再向 music_express 换带签名的直链；
// 任一环节慢一点就会撞上默认 8s，被判失败后触发自动降级/换源。
const JOOX_MAIN_PROCESS_TIMEOUT_SEC = 25
// Apple Music 走 HLS + FairPlay 解密：要下载整段 fMP4、请求两把模板并在本地解密，
// 首次播放链路较长；解密完成后有 file:// 缓存，后续播放直接命中。
const AM_MAIN_PROCESS_TIMEOUT_SEC = 180
const QS_SLOW_QUALITIES = new Set(['master', 'atmos_plus', 'atmos', 'hires', 'flac'])
const getMainProcessTimeoutMs = (source?: string, quality?: string): number => {
  const sec = parseInt(String(settingState.setting['player.mainProcessTimeout'] ?? ''), 10)
  const userMs =
    Number.isFinite(sec) && sec > 0 ? sec * 1000 : MAIN_PROCESS_TIMEOUT_DEFAULT_SEC * 1000
  if (source === 'qs' && quality && QS_SLOW_QUALITIES.has(quality)) {
    return Math.max(userMs, QS_MAIN_PROCESS_TIMEOUT_SEC * 1000)
  }
  if (source === 'joox') return Math.max(userMs, JOOX_MAIN_PROCESS_TIMEOUT_SEC * 1000)
  if (source === 'am') return Math.max(userMs, AM_MAIN_PROCESS_TIMEOUT_SEC * 1000)
  return userMs
}
const withMainProcessTimeout = <T>(task: Promise<T>, ms: number): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = BackgroundTimer.setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`get_play_url_timeout (${ms / 1000}s)`))
    }, ms)
    void task.then(
      (value) => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        if (settled) return
        settled = true
        BackgroundTimer.clearTimeout(timer)
        reject(err)
      }
    )
  })

/**
 * NetEase cloud-drive tracks live on the user's own cloud storage, not in the catalog.
 * Quality negotiation, URL caching and source switching are meaningless for them:
 * the only correct way to play one is asking NetEase for the cloud file URL.
 */
export const isWyCloudMusic = (musicInfo: LX.Music.MusicInfo): boolean => {
  if (musicInfo?.source !== 'wy') return false
  const meta = musicInfo.meta as any
  return Boolean(meta?.cloudSongId || meta?.isCloudMusic)
}

const getWyCloudSongId = (musicInfo: LX.Music.MusicInfo): string => {
  const meta = musicInfo.meta as any
  return String(meta?.cloudSongId ?? meta?.songId ?? '')
}

const formatCloudSongTag = (musicInfo: LX.Music.MusicInfo, cloudSongId: string): string => {
  const meta = musicInfo.meta as any
  return `song="${musicInfo.name}" singer="${musicInfo.singer}" id=${musicInfo.id} cloudSongId=${
    cloudSongId || 'none'
  } metaSongId=${meta?.songId ?? 'none'}`
}

export const getWyCloudMusicUrl = async (musicInfo: LX.Music.MusicInfo): Promise<string> => {
  const cloudSongId = getWyCloudSongId(musicInfo)
  const songTag = formatCloudSongTag(musicInfo, cloudSongId)
  if (!cloudSongId) {
    log.error(`WY_CLOUD event=failed reason=missing_cloud_song_id ${songTag}`)
    throw new Error('cloud song missing cloudSongId')
  }

  const startedAt = Date.now()
  try {
    const url = await musicSdk.wy.extended.getCloudMusicUrl(cloudSongId)
    if (!url) throw new Error('get_cloud_play_url_failed')
    const elapsed = Date.now() - startedAt
    console.log(`WY_CLOUD event=success elapsed=${elapsed}ms url=${url} ${songTag}`)
    log.info(`WY_CLOUD event=success elapsed=${elapsed}ms url=${url} ${songTag}`)
    return url
  } catch (error) {
    const elapsed = Date.now() - startedAt
    const reason = error instanceof Error ? error.message : String(error)
    log.error(`WY_CLOUD event=failed elapsed=${elapsed}ms reason=${reason} ${songTag}`)
    throw error
  }
}

/**
 * Get online music URL
 */
export const handleGetOnlineMusicUrl = (...args: Parameters<typeof handleGetOnlineMusicUrlInner>) =>
  handleGetOnlineMusicUrlInner(...args)

const handleGetOnlineMusicUrlInner = async ({
  musicInfo,
  quality,
  onToggleSource,
  isRefresh,
  allowToggleSource,
  silent = false,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource: boolean
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  silent?: boolean
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  quality: LX.Quality
  qualityDeclared: boolean
  isFromCache: boolean
}> => {
  if (isWyCloudMusic(musicInfo)) {
    const url = await getWyCloudMusicUrl(musicInfo)
    return {
      url,
      musicInfo,
      quality: quality ?? '128k',
      qualityDeclared: false,
      isFromCache: false,
    }
  }

  if (!(await global.lx.apiInitPromise[0])) {
    throw new Error('source init failed')
  }

  if (!(await waitUserApiSourceReady(musicInfo.source))) {
    throw new Error('user api source not ready')
  }

  if (!musicInfo.meta) {
    musicInfo.meta = {} as LX.Music.MusicInfoOnline['meta']
  }
  if (musicInfo.source === 'tx') {
    if (!musicInfo.meta.songmid || musicInfo.meta.songmid === undefined) {
      const fallbackSongmid =
        musicInfo.songmid || musicInfo.meta.songId || musicInfo.meta.id || musicInfo.id
      console.log('[TX songmid fallback]', {
        currentSongmid: musicInfo.meta.songmid,
        fallbackSongmid,
        musicInfoSongmid: musicInfo.songmid,
        metaSongId: musicInfo.meta.songId,
        metaId: musicInfo.meta.id,
        musicId: musicInfo.id,
      })
      musicInfo.meta.songmid = String(fallbackSongmid)
    }
  }
  const oldMeta = musicInfo as any
  if (!musicInfo.meta._qualitys && oldMeta._types) {
    musicInfo.meta._qualitys = oldMeta._types
    musicInfo.meta.qualitys = oldMeta.types
  }
  if (!musicInfo.meta.strMediaMid && oldMeta.strMediaMid) {
    musicInfo.meta.strMediaMid = oldMeta.strMediaMid
  }
  if (!musicInfo.meta.songId && oldMeta.songId) {
    musicInfo.meta.songId = oldMeta.songId
  }
  if (!musicInfo.meta.albumId && oldMeta.albumId) {
    musicInfo.meta.albumId = oldMeta.albumId
  }
  if (!musicInfo.meta.albumName && oldMeta.albumName) {
    musicInfo.meta.albumName = oldMeta.albumName
  }
  const preferredQuality = quality ?? getPreferredQuality(musicInfo.source)
  const targetQuality = getPlayQuality(preferredQuality, musicInfo, silent)
  if (preferredQuality !== targetQuality) {
  }

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']
  const debugCacheMode = settingState.setting['player.debugCacheMode']

  const cachedUrl = await getStoreMusicUrl(musicInfo, targetQuality)
  if (
    musicInfo.source !== 'am' &&
    cachedUrl &&
    !isRefresh &&
    enableCacheValidation &&
    debugCacheMode !== 'force-expire'
  ) {
    return {
      url: cachedUrl,
      musicInfo,
      quality: targetQuality,
      qualityDeclared: false,
      isFromCache: true,
    }
  }

  const tryGetMusicUrlWithFallback = async (
    qualities: LX.Quality[]
  ): Promise<{ url: string; type: LX.Quality; isQualityFallback?: boolean }> => {
    if (qualities.length === 0) {
      throw new Error('no available quality')
    }

    const currentQuality = qualities[0]

    const oldMusicInfo = toOldMusicInfo(musicInfo)

    let reqPromise
    try {
      reqPromise = musicSdk[musicInfo.source].getMusicUrl(oldMusicInfo, currentQuality).promise
    } catch (err: any) {
      reqPromise = Promise.reject(err)
    }

    return withMainProcessTimeout<{
      url: string
      type: LX.Quality
      isQualityFallback?: boolean
      ekey?: string
      format?: string
    }>(reqPromise, getMainProcessTimeoutMs(musicInfo.source, currentQuality)).then(
      async (result) => {
        if (!result.url || result.url.length < 10) {
          return result
        }
        const url = await toQmcRefResolved(result, musicInfo)
        if (url !== result.url) {
          console.log(
            `[QMC] 命中加密音质 format=${result.format || 'unknown'} action=use_local_stream`
          )
        }
        return url === result.url ? result : { ...result, url }
      }
    )
  }

  const availableQualities = getAvailableQualityKeys(musicInfo)
  const sortedQualities = availableQualities
    .filter((q) => QUALITY_RANK.includes(q))
    .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))

  const startIndex = sortedQualities.indexOf(targetQuality)
  const fallbackQualities = startIndex >= 0 ? sortedQualities.slice(startIndex) : sortedQualities

  return tryGetMusicUrlWithFallback(fallbackQualities)
    .then(({ url, type, isQualityFallback }) => {
      return {
        musicInfo,
        url,
        quality: type,
        qualityDeclared: isQualityFallback !== true && QUALITY_RANK.includes(type),
        isFromCache: false,
      }
    })
    .catch(async (err: any) => {
      throw err
    })
}

export const getOnlineOtherSourcePicUrl = async ({
  musicInfos,
  onToggleSource,
  isRefresh,
  retryedSource = [],
}: {
  musicInfos: LX.Music.MusicInfoOnline[]
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  let musicInfo: LX.Music.MusicInfoOnline | null = null

  while ((musicInfo = musicInfos.shift()!)) {
    if (retryedSource.includes(musicInfo.source)) continue
    retryedSource.push(musicInfo.source)
    console.log(
      `[PLAYER][toggle_source][pic] try source=${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}" | ${musicInfo.interval}`
    )
    onToggleSource(musicInfo)
    break
  }
  if (!musicInfo) throw new Error(global.i18n.t('toggle_source_failed'))

  if (musicInfo.meta.picUrl && !isRefresh)
    return { musicInfo, url: musicInfo.meta.picUrl, isFromCache: true }

  let reqPromise
  try {
    const sdk = musicSdk[musicInfo.source]
    if (!sdk?.getPic) throw new Error(`${musicInfo.source} does not support getPic`)
    reqPromise = sdk.getPic(toOldMusicInfo(musicInfo))
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }
  return reqPromise
    .then((url: string) => {
      return { musicInfo, url, isFromCache: false }
    })
    .catch((err: any) => {
      console.log(err)
      return getOnlineOtherSourcePicUrl({ musicInfos, onToggleSource, isRefresh, retryedSource })
    })
}

/**
 * Get online song cover
 */
export const handleGetOnlinePicUrl = async ({
  musicInfo,
  isRefresh,
  onToggleSource,
  allowToggleSource,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  allowToggleSource: boolean
}): Promise<{
  url: string
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  // console.log(musicInfo.source)
  let reqPromise
  try {
    const sdk = musicSdk[musicInfo.source]
    if (!sdk?.getPic) throw new Error(`${musicInfo.source} does not support getPic`)
    reqPromise = sdk.getPic(toOldMusicInfo(musicInfo))
  } catch (err) {
    reqPromise = Promise.reject(err)
  }
  return reqPromise
    .then((url: string) => {
      return { musicInfo, url, isFromCache: false }
    })
    .catch(async (err: any) => {
      console.log(err)
      if (!allowToggleSource) throw err
      onToggleSource()

      return getOtherSource(musicInfo).then((otherSource) => {
        // console.log('find otherSource', otherSource.length)
        if (otherSource.length) {
          return getOnlineOtherSourcePicUrl({
            musicInfos: [...otherSource],
            onToggleSource,
            isRefresh,
            retryedSource: [musicInfo.source],
          })
        }
        throw err
      })
    })
}

export const findOnlineCoverUrl = async (info: {
  name: string
  singer: string
  albumName: string
  interval: string
}): Promise<string | null> => {
  try {
    const searchResult = await findMusic({
      name: info.name || '',
      singer: info.singer || '',
      albumName: info.albumName || '',
      interval: info.interval || '',
      source: 'mg',
    })

    for (const rawMatched of searchResult) {
      const directImg = (rawMatched as any).img || (rawMatched as any).meta?.picUrl
      if (typeof directImg === 'string' && directImg.startsWith('http')) return directImg

      const converted = toNewMusicInfo(rawMatched)
      const matched = (converted || rawMatched) as LX.Music.MusicInfoOnline
      if (!musicSdk[matched.source]?.getPic) continue

      try {
        const result = await handleGetOnlinePicUrl({
          musicInfo: matched,
          isRefresh: true,
          onToggleSource: () => {},
          allowToggleSource: false,
        })
        if (result.url) return result.url
      } catch {}
    }
  } catch (error: any) {
    log.error(
      `ONLINE_COVER find_failed reason=${error instanceof Error ? error.message : String(error)}`
    )
  }
  return null
}

export const getOnlineOtherSourceLyricInfo = async ({
  musicInfos,
  onToggleSource,
  isRefresh,
  retryedSource = [],
}: {
  musicInfos: LX.Music.MusicInfoOnline[]
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  retryedSource?: LX.OnlineSource[]
}): Promise<{
  lyricInfo: LX.Music.LyricInfo | LX.Player.LyricInfo
  musicInfo: LX.Music.MusicInfoOnline
  isFromCache: boolean
}> => {
  let musicInfo: LX.Music.MusicInfoOnline | null = null

  while ((musicInfo = musicInfos.shift()!)) {
    if (retryedSource.includes(musicInfo.source)) continue
    retryedSource.push(musicInfo.source)
    console.log(
      `[PLAYER][toggle_source][lyric] try source=${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}" | ${musicInfo.interval}`
    )
    onToggleSource(musicInfo)
    break
  }
  if (!musicInfo) throw new Error(global.i18n.t('toggle_source_failed'))

  if (!isRefresh) {
    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo) return { musicInfo, lyricInfo, isFromCache: true }
  }

  let lyricInfo: LX.Music.LyricInfo
  try {
    lyricInfo = await requestOnlineLyric(musicInfo, 'toggle_source')
  } catch (err) {
    console.log(err)
    return getOnlineOtherSourceLyricInfo({ musicInfos, onToggleSource, isRefresh, retryedSource })
  }
  if (!hasUsableLyricText(lyricInfo.lyric)) {
    return getOnlineOtherSourceLyricInfo({ musicInfos, onToggleSource, isRefresh, retryedSource })
  }
  return { lyricInfo, musicInfo, isFromCache: false }
}

const requestOnlineLyric = async (
  musicInfo: LX.Music.MusicInfoOnline,
  logTag = 'online'
): Promise<LX.Music.LyricInfo> => {
  const sdk = musicSdk[musicInfo.source]
  if (!sdk?.getLyric) throw new Error(`${musicInfo.source} does not support getLyric`)
  const lyricInfo = await (sdk.getLyric(toOldMusicInfo(musicInfo)) as any).promise
  logLyricInfo(logTag, musicInfo, lyricInfo)
  return withPureMusicTimedFallback(lyricInfo)
}

/**
 * Get online lyric info
 */
export const handleGetOnlineLyricInfo = async (options: {
  musicInfo: LX.Music.MusicInfoOnline
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  allowToggleSource: boolean
}): Promise<{
  musicInfo: LX.Music.MusicInfoOnline
  lyricInfo: LX.Music.LyricInfo | LX.Player.LyricInfo
  isFromCache: boolean
}> => {
  const { musicInfo } = options
  let lyricInfo: LX.Music.LyricInfo
  try {
    lyricInfo = await requestOnlineLyric(musicInfo)
  } catch (err) {
    if (getLogFilter('lyric')) {
      console.log(
        `[LYRIC][parse] online_fetch_failed | source=${musicInfo.source} id=${musicInfo.id} | ${err instanceof Error ? err.message : String(err)}`
      )
    }
    throw err
  }

  if (!hasUsableLyricText(lyricInfo.lyric)) {
    if (getLogFilter('lyric')) {
      console.log(
        `[LYRIC][parse] online_empty_lyric | source=${musicInfo.source} id=${musicInfo.id} lines=0`
      )
    }
    throw new Error(NO_LYRIC_ERROR_MESSAGE)
  }

  return { musicInfo, lyricInfo, isFromCache: false }
}
