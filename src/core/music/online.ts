import {
  LYRIC_LX_VERSION,
  saveLyric,
  saveMusicUrl,
  invalidateMusicUrl,
  getMusicUrl as getStoreMusicUrl,
} from '@/utils/data'
import { validateAudioUrl } from './urlValidator'
import { getMusicUrlIdentityError } from './urlIdentity'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import {
  isEncryptedAudio,
  isQmcRef,
  isQmcRelayUrl,
  normalizeStoredUrl,
  qmcRequestContextOf,
  resolvePlayableUrl,
} from '@/core/qmc'
import { toQmcRefResolved } from '@/core/qmc/ekeyResolver'

import playerAction from '@/store/player/action'
import {
  buildLyricInfo,
  getPlayQuality,
  getPreferredQuality,
  handleGetOnlineLyricInfo,
  handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl,
  getCachedLyricInfo,
  isWyCloudMusic,
  getWyCloudMusicUrl,
  QUALITY_RANK,
} from './utils'

import { getLogFilter } from '@/utils/debugLog'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/wy/musicDetail.js'
import { fetchAndApplyTxDetailedQuality } from '@/utils/musicSdk/tx/musicDetail.js'
import { fetchAndApplyKgDetailedQuality } from '@/utils/musicSdk/kg/musicDetail.js'

/* export const setMusicUrl = ({ musicInfo, type, url }: {
  musicInfo: LX.Music.MusicInfo
  type: LX.Quality
  url: string
}) => {
  saveMusicUrl(musicInfo, type, url)
}

export const setPic = (datas: {
  listId: string
  musicInfo: LX.Music.MusicInfo
  url: string
}) => {
  datas.musicInfo.img = datas.url
  updateMusicInfo({
    listId: datas.listId,
    id: datas.musicInfo.songmid,
    data: { img: datas.url },
    musicInfo: datas.musicInfo,
  })
}
 */

type GetOnlineMusicUrlParams = {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  silent?: boolean
  isPreload?: boolean
}

const getMusicUrlInner = async ({
  musicInfo,
  quality,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
  silent = false,
  isPreload = false,
}: GetOnlineMusicUrlParams): Promise<string> => {
  // }

  let currentMusicInfo = musicInfo
  const preferredQuality = quality ?? getPreferredQuality(currentMusicInfo.source)

  if (!currentMusicInfo.meta) {
    currentMusicInfo.meta = {} as LX.Music.MusicInfoOnline['meta']
  }
  const oldMeta = currentMusicInfo as any
  if (!currentMusicInfo.meta._qualitys && oldMeta._types) {
    currentMusicInfo.meta._qualitys = oldMeta._types
    currentMusicInfo.meta.qualitys = oldMeta.types
  }
  if (!currentMusicInfo.meta.strMediaMid && oldMeta.strMediaMid) {
    currentMusicInfo.meta.strMediaMid = oldMeta.strMediaMid
  }
  if (!currentMusicInfo.meta.songId && oldMeta.songId) {
    currentMusicInfo.meta.songId = oldMeta.songId
  }
  if (!currentMusicInfo.meta.albumId && oldMeta.albumId) {
    currentMusicInfo.meta.albumId = oldMeta.albumId
  }
  if (!currentMusicInfo.meta.albumName && oldMeta.albumName) {
    currentMusicInfo.meta.albumName = oldMeta.albumName
  }

  /*
    Cloud-drive tracks are played straight from the cloud file, like WebDAV/local music:
    get the URL and play it. The online pipeline below would treat them as catalog songs
    (quality negotiation, URL cache, source switching), which is how a cloud-only track
    ended up being played from another platform.
  */
  if (isWyCloudMusic(currentMusicInfo)) {
    return getWyCloudMusicUrl(currentMusicInfo)
  }

  const isWySource = currentMusicInfo.source === 'wy'
  const hasFullDetails = currentMusicInfo.meta?._full

  if (isWySource && !hasFullDetails) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys)
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  if (currentMusicInfo.source === 'tx' && !currentMusicInfo.meta?._full) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys || {})
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyTxDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyTxDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  if (currentMusicInfo.source === 'kg' && !currentMusicInfo.meta?._full) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys || {})
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyKgDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyKgDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  const targetQuality = getPlayQuality(preferredQuality, currentMusicInfo, silent)

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']

  const shouldSaveCache = enableCacheValidation

  const saveUrl = (musicInfo: LX.Music.MusicInfo, quality: LX.Quality, url: string) => {
    if (shouldSaveCache) {
      void saveMusicUrl(musicInfo, quality, url)
    }
  }

  if (isRefresh && enableCacheValidation) {
    await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  if (!isRefresh && enableCacheValidation && currentMusicInfo.source !== 'am') {
    let cachedUrl = await getStoreMusicUrl(currentMusicInfo, targetQuality)
    if (cachedUrl) {
      cachedUrl = normalizeStoredUrl(cachedUrl)
      if (settingState.setting['player.debugInjectFakeUrl']) {
        cachedUrl = 'http://127.0.0.1:1/expired_url_simulated'
        if (!silent) console.log(`URL_CACHE event=debug_fake_url_injected purpose=simulate_expired`)
      }
      if (!silent)
        console.log(
          `URL_CACHE event=cache_hit action=probing quality=${targetQuality} url=${cachedUrl}`
        )
      try {
        const probeUrl = isQmcRef(cachedUrl) ? await resolvePlayableUrl(cachedUrl) : cachedUrl
        const probeResult = await validateAudioUrl(probeUrl, targetQuality, undefined, undefined, {
          timeout: 3000,
          source: currentMusicInfo.source,
        })
        const debugMode = settingState.setting['player.debugCacheMode']
        let isValid: boolean
        let debugTag = ''
        if (debugMode === 'force-expire') {
          isValid = false
          debugTag = ' [debug_force_expire]'
        } else if (debugMode === 'force-valid') {
          isValid = true
          debugTag = ' [debug_fake_200]'
        } else {
          isValid = probeResult.valid
        }
        if (isValid) {
          if (!silent)
            console.log(
              `URL_CACHE event=probe_valid action=use_cache debug_tag=${debugTag} quality=${targetQuality} url=${cachedUrl}`
            )
          return cachedUrl
        }
        if (!silent)
          console.log(
            `URL_CACHE event=probe_invalid action=invalidate_and_refetch http_status=${probeResult.httpStatus} debug_tag=${debugTag}`
          )
        try {
          await invalidateMusicUrl(currentMusicInfo, targetQuality)
        } catch (e) {
          if (!silent)
            console.log(`URL_CACHE event=invalidate_failed error=${(e as any)?.message || e}`)
        }
      } catch (e) {
        if (!silent)
          console.log(
            `URL_CACHE event=probe_error action=keep_cache error=${(e as any)?.message || e} url=${cachedUrl}`
          )
        return cachedUrl
      }
    } else {
      if (!silent)
        console.log(`URL_CACHE event=cache_miss action=request_api quality=${targetQuality}`)
    }
  } else if (!isRefresh && !enableCacheValidation) {
    if (!silent)
      console.log(`URL_CACHE event=cache_disabled action=request_api quality=${targetQuality}`)
  }

  try {
    const result = await handleGetOnlineMusicUrl({
      musicInfo: currentMusicInfo,
      quality: targetQuality,
      onToggleSource,
      isRefresh,
      allowToggleSource,
      silent,
    })
    const resultMusicInfo = result.musicInfo ?? currentMusicInfo
    const identityError = getMusicUrlIdentityError(
      resultMusicInfo.source,
      resultMusicInfo.meta?.copyrightId,
      result.url
    )
    if (identityError) throw new Error(identityError)
    const declaredQuality = result.qualityDeclared ? result.quality : undefined
    if (result.musicInfo && result.musicInfo.source !== currentMusicInfo.source) {
      if (!isPreload) {
        playerAction.setActualSource(result.musicInfo.source)
      }
      if (!silent)
        console.log(
          `[API][fetch] source_switch_success: ${currentMusicInfo.source} -> ${result.musicInfo.source} | url: ${result.url}`
        )
      if (result.qualityDeclared) saveUrl(result.musicInfo, result.quality, result.url)
    } else {
      if (result.qualityDeclared) {
        if (!silent)
          console.log(
            `URL_CACHE event=save declared=true quality=${result.quality} url=${result.url}`
          )
        saveUrl(currentMusicInfo, result.quality, result.url)
      } else if (shouldSaveCache) {
        if (!silent)
          console.log(
            `URL_CACHE event=save declared=false fallback_quality=${targetQuality} url=${result.url}`
          )
        saveUrl(currentMusicInfo, targetQuality, result.url)
      } else {
        if (!silent)
          console.log(`URL_CACHE event=save_skipped reason=cache_disabled url=${result.url}`)
      }
    }
    if (!silent)
      console.log(
        `[API][fetch] success | declared=${declaredQuality ?? 'undeclared'} | requested=${targetQuality} | platform=${currentMusicInfo.source} | url: ${result.url}`
      )
    return result.url
  } catch (apiError) {
    if (enableCacheValidation) await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  //         playerAction.setPlayQuality(targetQuality)
  //       }
  //       saveUrl(currentMusicInfo, targetQuality, url);

  throw new Error('all_play_url_fetch_methods_failed')
}

export const getMusicUrl = async (params: GetOnlineMusicUrlParams): Promise<string> => {
  const rawUrl = await getMusicUrlInner(params)
  if (!rawUrl) return rawUrl

  let url = normalizeStoredUrl(rawUrl)
  if (!isQmcRef(url) && isEncryptedAudio(url)) {
    url = await toQmcRefResolved({ url }, params.musicInfo)
  }

  if (!isQmcRef(url) && !isQmcRelayUrl(url)) return url
  return resolvePlayableUrl(url, qmcRequestContextOf(params.musicInfo.source))
}

export const getPicUrl = async ({
  musicInfo,
  listId,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoOnline
  listId?: string | null
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  if (musicInfo.meta.picUrl && !isRefresh) return musicInfo.meta.picUrl
  return handleGetOnlinePicUrl({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(
    ({ url, musicInfo: targetMusicInfo, isFromCache }) => {
      // picRequest = null
      if (listId) {
        musicInfo.meta.picUrl = url
        void updateListMusics([{ id: listId, musicInfo }])
      }
      // savePic({ musicInfo, url, listId })
      return url
    }
  )
}
export const getLyricInfo = async ({
  musicInfo,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoOnline
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  let cachedLyricInfo: LX.Music.LyricInfo | null = null
  if (!isRefresh) {
    cachedLyricInfo = await getCachedLyricInfo(musicInfo)
    if (cachedLyricInfo) {
      const hasTranslation = !!(cachedLyricInfo.tlyric && cachedLyricInfo.tlyric.trim().length > 0)
      // 旧版本写入的逐字歌词可能缺少强制逐字标记，按缓存里的歌词版本判断是否回源一次；
      // 新缓存（saveLyric 写入 LYRIC_LX_VERSION）正常命中。
      const needsQsWordLyric =
        (musicInfo.source === 'qs' || (musicInfo.source as string) === 'joox') &&
        !!cachedLyricInfo.lxlyric &&
        cachedLyricInfo.lxlyricVersion !== LYRIC_LX_VERSION
      if (!needsQsWordLyric && (hasTranslation || musicInfo.source !== 'tx')) {
        if (getLogFilter('lyric')) {
          console.log(
            `[LYRIC][parse] cache_hit | source=${musicInfo.source} id=${musicInfo.id} | ${musicInfo.name} - ${musicInfo.singer}`
          )
        }
        return buildLyricInfo(cachedLyricInfo)
      }
    }
  }
  // lrcRequest = music[musicInfo.source].getLyric(musicInfo)
  return handleGetOnlineLyricInfo({ musicInfo, onToggleSource, isRefresh, allowToggleSource })
    .then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
      if (isFromCache) return buildLyricInfo(lyricInfo)

      const apiHasTranslation = !!(lyricInfo.tlyric && lyricInfo.tlyric.trim().length > 0)
      if (!apiHasTranslation && cachedLyricInfo?.lyric) {
        const merged = { ...lyricInfo, lyric: lyricInfo.lyric || cachedLyricInfo.lyric }
        if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, merged)
        else void saveLyric(targetMusicInfo, merged)
        return buildLyricInfo(merged)
      }

      if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, lyricInfo)
      else void saveLyric(targetMusicInfo, lyricInfo)

      return buildLyricInfo(lyricInfo)
    })
    .catch(async (err) => {
      if (cachedLyricInfo?.lyric) {
        return buildLyricInfo(cachedLyricInfo)
      }
      throw err
    })
}
