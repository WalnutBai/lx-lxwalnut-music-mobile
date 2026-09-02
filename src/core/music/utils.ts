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
import playerState from '@/store/player/state'
import { requestMsg } from '@/utils/message'
import BackgroundTimer from 'react-native-background-timer'
import { apis } from '@/utils/musicSdk/api-source'
import wySdk from '@/utils/musicSdk/wy'
import { log } from '@/utils/log'
import { state as userApiState } from '@/store/userApi'
import { getLogFilter } from '@/utils/debugLog'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { getConfiguredUserApiId, getUserApiAdapterById, setUserApi } from '@/core/userApi'

const isEnableUserApiLog = () => global.lx.isEnableUserApiLog

const userApiLog = {
  info: (...msgs: any[]) => {
    if (!global.lx.isEnableLog) return
    if (!isEnableUserApiLog()) return
    log.info(...msgs)
  },
  error: (...msgs: any[]) => {
    if (!global.lx.isEnableLog) return
    if (!isEnableUserApiLog()) return
    log.error(...msgs)
  },
}

const getOtherSourcePromises = new Map()
export const existTimeExp = /\[\d{1,2}:.*\d{1,4}\]/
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

  // if (!isRefresh) {
  //   const cachedInfo = await getOtherSourceFromStore(musicInfo.id)
  //   if (cachedInfo.length) return cachedInfo
  // }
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
      // if (otherSource.length) void saveOtherSourceFromStore(musicInfo.id, otherSource)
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
): Promise<LX.Player.LyricInfo | null> => {
  const playerLyricInfo = await getPlayerLyric(musicInfo)
  if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
    return playerLyricInfo
  }

  let lrcInfo = await getStoreLyric(musicInfo)
  // lrcInfo = {}
  if (existTimeExp.test(lrcInfo.lyric) && lrcInfo.tlyric != null) {
    // if (musicInfo.lrc.startsWith('\ufeff[id:$00000000]')) {
    //   let str = musicInfo.lrc.replace('\ufeff[id:$00000000]\n', '')
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // } else if (musicInfo.lrc.startsWith('[id:$00000000]')) {
    //   let str = musicInfo.lrc.replace('[id:$00000000]\n', '')
    //   commit('setLrc', { musicInfo, lyric: str, tlyric: musicInfo.tlrc, lxlyric: musicInfo.tlrc })
    // }

    // if (lrcInfo.lxlyric == null) {
    //   switch (musicInfo.source) {
    //     case 'kg':
    //     case 'kw':
    //     case 'mg':
    //       break
    //     default:
    //       return lrcInfo
    //   }
    // } else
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
      const hasLyric = lyricInfo?.lyric?.length > 0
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
      const hasUrl = !!url && url.length > 0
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
export type QualitySettingKind = 'play' | 'download'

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

export const getPlayQuality = (
  preferredQuality: LX.Quality,
  musicInfo: LX.Music.MusicInfoOnline,
  silent = false
): LX.Quality => {
  const availableQualities = musicInfo.meta._qualitys

  const validPreferredQuality = QUALITY_RANK.includes(preferredQuality) ? preferredQuality : '128k'

  const startIndex = QUALITY_RANK.indexOf(validPreferredQuality)

  const searchIndex = startIndex === -1 ? 0 : startIndex

  for (let i = searchIndex; i < QUALITY_RANK.length; i++) {
    const quality = QUALITY_RANK[i]
    if (availableQualities[quality]) {
      if (!silent && getLogFilter('player_quality')) {
        console.log(`[音质选择] 偏好: ${preferredQuality} -> 实际: ${quality}`)
      }
      return quality
    }
  }

  if (!silent && getLogFilter('player_quality')) {
    console.log(`[音质选择] 偏好: ${preferredQuality} -> 兜底: 128k`)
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
        `[换源校验] ❌ 跳过: ${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}" (歌名${nameMatch ? '✓' : '✗'} 歌手${singerMatch ? '✓' : '✗'})`
      )
      continue
    }

    console.log(
      `[换源校验] ✅ 匹配: ${musicInfo.source} | "${musicInfo.name}" - "${musicInfo.singer}"`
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
  if (cachedUrl && !isRefresh && enableCacheValidation) {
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
      .then((result: { url: string; type: LX.Quality; isQualityFallback?: boolean }) => {
        return result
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

  const availableQualities = Object.keys(musicInfo.meta._qualitys ?? {}) as LX.Quality[]
  const sortedQualities = availableQualities
    .filter((q) => QUALITY_RANK.includes(q))
    .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))

  const startIndex = sortedQualities.indexOf(itemQuality)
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
    .catch((err: any) => {
      if (err.message == requestMsg.tooManyRequests) {
        throw err
      }
      return getOnlineOtherSourceMusicUrl({
        musicInfos,
        quality,
        onToggleSource,
        isRefresh,
        retryedSource,
      })
    })
}

export const getUserDefinedSourceList = (
  excludeSourceId?: string,
  platform?: LX.OnlineSource
): Array<{ id: string; name: string }> => {
  const currentSource = platform
    ? getConfiguredUserApiId(platform)
    : settingState.setting['common.apiSource']
  const builtinSources: Array<{ id: string; name: string }> = musicSdk.sources
  const filteredBuiltinSources = builtinSources
    .filter((source) => source.id !== excludeSourceId)
    .map((source) => ({ id: source.id, name: source.name }))
  const userSources = userApiState.list
    .filter((api) => api.id !== excludeSourceId && api.id !== currentSource)
    .map((api) => ({ id: api.id, name: api.name }))
  return [...userSources, ...filteredBuiltinSources.filter((source) => source.id !== currentSource)]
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

  console.log('[播放策略] [切换音源] ========== 开始切换插件 ==========')
  console.log(
    '[播放策略] [切换音源] 当前平台:',
    musicInfo.source,
    '| 当前API源:',
    getConfiguredUserApiId(musicInfo.source)
  )
  console.log(
    '[播放策略] [切换音源] 可用插件列表:',
    sourceList.map((source) => `${source.name}(${source.id})`).join(', ') || '无'
  )
  console.log('[播放策略] [切换音源] 最大尝试次数:', maxRetry)

  let triedCount = 0
  const PLUGIN_TIMEOUT_MS = 8000

  const tryWithApiSource = async (
    apiSourceId: string
  ): Promise<{ url: string; type: LX.Quality; isQualityFallback?: boolean } | null> => {
    try {
      if (/^user_api/.test(apiSourceId)) {
        await setUserApi(apiSourceId)
        const adapter = getUserApiAdapterById(apiSourceId, musicInfo.source)
        if (!adapter?.getMusicUrl) return null
        const result = await adapter.getMusicUrl(toOldMusicInfo(musicInfo), preferredQuality)
          .promise
        return result.url ? result : null
      }
      const platformSdk = musicSdk[musicInfo.source]
      const result = await platformSdk.getMusicUrl(toOldMusicInfo(musicInfo), preferredQuality)
        .promise
      return result?.url ? result : null
    } catch (err: unknown) {
      console.log(
        `[播放策略] [切换音源]   getMusicUrl 错误: ${err instanceof Error ? err.message : String(err)}`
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
      `[播放策略] [切换音源] >>> 第 ${triedCount} 次尝试 - 插件: "${source.name}" (${source.id})`
    )

    try {
      const result = await tryWithApiSourceWithTimeout(source.id)

      if (result?.url) {
        console.log(`[播放策略] [切换音源]   插件 "${source.name}" 返回URL，开始验证...`)
        const { valid, actualQuality, qualityConfidence } = await validateAudioUrl(
          result.url,
          preferredQuality,
          musicInfo.meta._qualitys,
          (msg) => console.log(`[URL验证] ${msg}`),
          { source: musicInfo.source }
        )
        if (!valid) {
          console.log(`[播放策略] [切换音源]   插件 "${source.name}" URL不可播放，尝试下一个插件`)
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
        console.log(`[播放策略] [切换音源] ========== 切换插件成功! ==========`)
        console.log(`[播放策略] [切换音源] 成功插件: "${source.name}" (${source.id})`)
        onToggleSource(musicInfo)
        return {
          url: result.url,
          musicInfo,
          quality: confirmedQuality ?? declaredQuality ?? preferredQuality,
          qualityDeclared: confirmedQuality != null || declaredQuality != null,
          isFromCache: false,
        }
      }
      console.log(`[播放策略] [切换音源]   插件 "${source.name}" 超时或未返回播放地址`)
    } catch (err: unknown) {
      console.log(
        `[播放策略] [切换音源]   插件 "${source.name}" 请求失败: ${err instanceof Error ? err.message : String(err)}`
      )
    }
  }

  console.log('[播放策略] [切换音源] ========== 所有插件均尝试失败 ==========')
  throw new Error(global.i18n.t('toggle_source_failed'))
}

/**
 * Get online music URL
 */
export const handleGetOnlineMusicUrl = async ({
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
  if (!(await global.lx.apiInitPromise[0])) {
    throw new Error('source init failed')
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
  if (musicInfo.source === 'wy' && musicInfo.meta.isCloudMusic) {
    const result = await musicSdk.wy.getMusicUrl(toOldMusicInfo(musicInfo), quality ?? '128k')
      .promise
    if (!result?.url) throw new Error('获取云盘播放链接失败')
    return {
      url: result.url,
      musicInfo,
      quality: quality ?? '128k',
      qualityDeclared: false,
      isFromCache: false,
    }
  }

  const preferredQuality = quality ?? getPreferredQuality(musicInfo.source)
  const targetQuality = getPlayQuality(preferredQuality, musicInfo, silent)
  if (preferredQuality !== targetQuality) {
  }

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']
  const debugCacheMode = settingState.setting['player.debugCacheMode']

  const cachedUrl = await getStoreMusicUrl(musicInfo, targetQuality)
  // 调试模式 force-expire：强制跳过缓存，模拟 URL 过期
  if (cachedUrl && !isRefresh && enableCacheValidation && debugCacheMode !== 'force-expire') {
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

    return reqPromise
      .then((result: { url: string; type: LX.Quality; isQualityFallback?: boolean }) => {
        if (!result.url || result.url.length < 10) {
        }
        return result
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

  const availableQualities = Object.keys(musicInfo.meta._qualitys ?? {}) as LX.Quality[]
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
      if (!allowToggleSource) {
        throw err
      }

      if (err.message == requestMsg.tooManyRequests) {
        throw err
      }

      onToggleSource()

      return getOtherSource(musicInfo).then((otherSource) => {
        if (otherSource.length > 0) {
          console.log(`[跨平台搜索] 搜索到 ${otherSource.length} 首可换源歌曲`)
          for (const item of otherSource) {
            console.log(
              `[跨平台搜索]   ${item.source} | ${item.name} - ${item.singer} | 时长: ${item.interval}`
            )
          }
          return getOnlineOtherSourceMusicUrl({
            musicInfos: [...otherSource],
            onToggleSource,
            quality,
            isRefresh,
            retryedSource: [musicInfo.source],
          })
        }
        throw err
      })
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
    // if (!assertApiSupport(musicInfo.source)) continue
    console.log(
      'try toggle to: ',
      musicInfo.source,
      musicInfo.name,
      musicInfo.singer,
      musicInfo.interval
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
    // if (!assertApiSupport(musicInfo.source)) continue
    console.log(
      'try toggle to: ',
      musicInfo.source,
      musicInfo.name,
      musicInfo.singer,
      musicInfo.interval
    )
    onToggleSource(musicInfo)
    break
  }
  if (!musicInfo) throw new Error(global.i18n.t('toggle_source_failed'))

  if (!isRefresh) {
    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo) return { musicInfo, lyricInfo, isFromCache: true }
  }

  let reqPromise
  try {
    // TODO: remove any type
    reqPromise = (musicSdk[musicInfo.source].getLyric(toOldMusicInfo(musicInfo)) as any).promise
  } catch (err: any) {
    reqPromise = Promise.reject(err)
  }
  // retryedSource.includes(musicInfo.source)
  return reqPromise
    .then(async (lyricInfo: LX.Music.LyricInfo) => {
      return existTimeExp.test(lyricInfo.lyric)
        ? {
            lyricInfo,
            musicInfo,
            isFromCache: false,
          }
        : Promise.reject(new Error('failed'))
    })
    .catch((err: any) => {
      console.log(err)
      return getOnlineOtherSourceLyricInfo({ musicInfos, onToggleSource, isRefresh, retryedSource })
    })
}

/**
 * Get online lyric info
 */
export const handleGetOnlineLyricInfo = async ({
  musicInfo,
  onToggleSource,
  isRefresh,
  allowToggleSource,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  onToggleSource: (musicInfo?: LX.Music.MusicInfoOnline) => void
  isRefresh: boolean
  allowToggleSource: boolean
}): Promise<{
  musicInfo: LX.Music.MusicInfoOnline
  lyricInfo: LX.Music.LyricInfo | LX.Player.LyricInfo
  isFromCache: boolean
}> => {
  // console.log(musicInfo.source)
  let reqPromise
  try {
    // TODO: remove any type
    reqPromise = (musicSdk[musicInfo.source].getLyric(toOldMusicInfo(musicInfo)) as any).promise
  } catch (err) {
    reqPromise = Promise.reject(err)
  }
  return reqPromise
    .then(async (lyricInfo: LX.Music.LyricInfo) => {
      return existTimeExp.test(lyricInfo.lyric)
        ? {
            musicInfo,
            lyricInfo,
            isFromCache: false,
          }
        : Promise.reject(new Error('failed'))
    })
    .catch(async (err: any) => {
      console.log(err)
      if (!allowToggleSource) throw err

      onToggleSource()

      return getOtherSource(musicInfo).then((otherSource) => {
        // console.log('find otherSource', otherSource.length)
        if (otherSource.length) {
          return getOnlineOtherSourceLyricInfo({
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
