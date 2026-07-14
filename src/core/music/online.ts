import { saveLyric, saveMusicUrl, invalidateMusicUrl, clearMusicUrl, getMusicUrl as getStoreMusicUrl, storageDataPrefix } from '@/utils/data'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'

import wySdk from '@/utils/musicSdk/wy'
import {
  buildLyricInfo,
  getPlayQuality,
  handleGetOnlineLyricInfo,
  handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl,
  getCachedLyricInfo, QUALITY_RANK,
} from './utils'
import {toast} from "@/utils/tools.ts"
import {fetchAndApplyDetailedQuality} from "@/utils/musicSdk/wy/musicDetail.js"
import userState from '@/store/user/state'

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

export const getMusicUrl = async ({
  musicInfo,
  quality,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
  silent = false,
  isPreload = false,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  silent?: boolean
  isPreload?: boolean
}): Promise<string> => {
  // if (!musicInfo._types[type]) {
  //   if (!(musicInfo.source == 'kw' && type == '128k')) throw new Error('该歌曲没有可播放的音频')

  //   // return Promise.reject(new Error('该歌曲没有可播放的音频'))
  // }

  let currentMusicInfo = musicInfo;
  const preferredQuality = playerState.playQuality || settingState.setting['player.playQuality'];

  if (!silent) {
    console.log(`[online.ts] ${currentMusicInfo.source} | ${preferredQuality}`)
    console.log("播放：currentMusicInfo:", currentMusicInfo);
  }

  const isWySource = currentMusicInfo.source === 'wy';
  const hasFullDetails = currentMusicInfo.meta._full;

  if (isWySource && !hasFullDetails) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys);
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality);
    let maxAvailableQualityIndex = Number.MAX_VALUE;
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q);
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi;
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0;
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      if (!silent) console.log('用户想要的音质比当前已知的最好音质还要高，获取音质详情');
      const detailed = await fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent);
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed;
      }
    } else {
      if (!silent) console.log('用户想要的音质比当前已知的最好音质还要低，无需获取音质详情');
      void fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent);
    }
  }

  const targetQuality = quality ?? getPlayQuality(preferredQuality, currentMusicInfo, silent);

  if (!silent && targetQuality !== preferredQuality) {
    const { default: playerAction } = await import('@/store/player/action')
    playerAction.setPlayQuality(targetQuality)
  }

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']

  const shouldSaveCache = enableCacheValidation

  const saveUrl = (musicInfo: LX.Music.MusicInfo, quality: LX.Quality, url: string) => {
    if (shouldSaveCache) {
      void saveMusicUrl(musicInfo, quality, url)
    }
  }

  // 如果是刷新请求且缓存开启，先清空上次失败的缓存
  if (isRefresh && enableCacheValidation) {
    await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  // 开启状态：如果本地已有可用的缓存，则直接读取，降低请求
  if (!isRefresh && enableCacheValidation) {
    const cachedUrl = await getStoreMusicUrl(currentMusicInfo, targetQuality)
    if (cachedUrl) {
      console.log(`[URL缓存] ✅ 缓存命中，直接使用 (音质: ${targetQuality})`)
      console.log(`[URL缓存] URL: ${cachedUrl}`)
      return cachedUrl
    }
    console.log(`[URL缓存] 无缓存，继续请求API`)
  } else if (!isRefresh && !enableCacheValidation) {
    console.log(`[URL缓存] 缓存已关闭，直接请求API (音质: ${targetQuality})`)
  }

  const highQualityLevels: LX.Quality[] = ['flac', 'hires', 'master', 'atmos', 'atmos_plus'];

  const isVipUser = userState.wy_vip_type !== 0;
  const isVipSong = currentMusicInfo.meta.fee === 1;
  const isHighQuality = highQualityLevels.includes(targetQuality);

  const preferApi = !isWySource || (!isVipUser && (isVipSong || isHighQuality))

  if (!silent) console.log("vip:" + userState.wy_vip_type)
  if (preferApi) {
    try {
      if (!silent) console.log('Attempting to get music URL via custom API');
      const result = await handleGetOnlineMusicUrl({
        musicInfo: currentMusicInfo,
        quality: targetQuality,
        onToggleSource,
        isRefresh,
        allowToggleSource,
        silent,
      });
      if (!silent) console.log(`[online.ts] 插件返回: ${result.quality} | ${result.url}`);
      
      if (!isPreload && result.quality && result.quality !== targetQuality) {
        const { default: playerAction } = await import('@/store/player/action')
        playerAction.setPlayQuality(result.quality)
      }

      if (result.musicInfo && result.musicInfo.source !== currentMusicInfo.source) {
        if (!isPreload) {
          const { default: playerAction } = await import('@/store/player/action')
          playerAction.setActualSource(result.musicInfo.source)
        }
        if (!silent) console.log(`[online.ts] 换源成功: ${currentMusicInfo.source} -> ${result.musicInfo.source}`)
        saveUrl(result.musicInfo, result.quality, result.url);
      } else {
        saveUrl(currentMusicInfo, result.quality, result.url);
      }
      if (!silent) console.log(`[API获取] ✅ 成功 (音质: ${result.quality})`)
      if (!silent) console.log(`[API来源] URL: ${result.url}`)
      if (shouldSaveCache) console.log(`[URL缓存] 写入缓存: 歌曲: ${currentMusicInfo.name} | 音质: ${result.quality}`)
      return result.url;
    } catch (apiError) {
      if (!silent) console.log(`[online.ts] 插件失败: ${(apiError as any)?.message || apiError}`)
      if (enableCacheValidation) await invalidateMusicUrl(currentMusicInfo, targetQuality)
      throw apiError;
    }
  }

  if (musicInfo.source == 'wy' && settingState.setting['common.wy_cookie']) {
    try {
      const { url } = await wySdk.cookie.getMusicUrl(currentMusicInfo, targetQuality).promise;
      if (url) {
        if (!isPreload) {
          const { default: playerAction } = await import('@/store/player/action')
          playerAction.setPlayQuality(targetQuality)
        }
        saveUrl(currentMusicInfo, targetQuality, url);
        if (currentMusicInfo.id !== musicInfo.id) saveUrl(musicInfo, targetQuality, url);
        if (!silent) console.log(`[API获取] ✅ WY Cookie成功 (音质: ${targetQuality})`)
        if (!silent) console.log(`[API来源] URL: ${url}`)
        return url;
      }
    } catch (error) {
      if (!silent) console.log('Get music url with cookie failed, fallback to custom api', error);
    }
  }

  return handleGetOnlineMusicUrl({
    musicInfo: currentMusicInfo,
    quality: targetQuality,
    onToggleSource,
    isRefresh,
    allowToggleSource,
    silent,
  }).then(async ({ url, quality: returnedQuality, musicInfo: targetMusicInfo, isFromCache }) => {
    if (!isPreload && returnedQuality && returnedQuality !== targetQuality) {
      const { default: playerAction } = await import('@/store/player/action')
      playerAction.setPlayQuality(returnedQuality)
    }

    if (targetMusicInfo && targetMusicInfo.source !== currentMusicInfo.source) {
      if (!isPreload) {
        const { default: playerAction } = await import('@/store/player/action')
        playerAction.setActualSource(targetMusicInfo.source)
      }
      if (!silent) console.log(`[online.ts] 换源成功: ${currentMusicInfo.source} -> ${targetMusicInfo.source}`)
      if (!isFromCache) saveUrl(targetMusicInfo, returnedQuality, url)
    } else {
      if (targetMusicInfo.id != currentMusicInfo.id && !isFromCache)
        saveUrl(targetMusicInfo, returnedQuality, url)
      saveUrl(currentMusicInfo, returnedQuality, url)
    }
    if (currentMusicInfo.id !== musicInfo.id) saveUrl(musicInfo, returnedQuality, url)
    if (!silent) console.log(`[API获取] ✅ 默认路径成功 (音质: ${returnedQuality})`)
    if (!silent) console.log(`[API来源] URL: ${url}`)
    return url
  })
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
      if (hasTranslation || musicInfo.source !== 'tx') {
        return buildLyricInfo(cachedLyricInfo)
      }
    }
  }
  // lrcRequest = music[musicInfo.source].getLyric(musicInfo)
  return handleGetOnlineLyricInfo({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(
    async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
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
    }
  ).catch(async (err) => {
    if (cachedLyricInfo?.lyric) {
      return buildLyricInfo(cachedLyricInfo)
    }
    throw err
  })
}
