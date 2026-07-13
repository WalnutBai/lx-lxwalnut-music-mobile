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
}: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  silent?: boolean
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

  // 如果是刷新请求，先清空上次失败的缓存
  if (isRefresh) {
    await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  // 如果不是刷新请求，先检查缓存
  if (!isRefresh) {
    const cachedUrl = await getStoreMusicUrl(currentMusicInfo, targetQuality)
    if (cachedUrl) {
      console.log(`[online.ts] 缓存命中! 音质: ${targetQuality}, URL: ${cachedUrl}`)
      return cachedUrl
    }
    console.log(`[online.ts] 缓存未命中, 质质: ${targetQuality}`)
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
      
      if (result.quality && result.quality !== targetQuality) {
        const { default: playerAction } = await import('@/store/player/action')
        playerAction.setPlayQuality(result.quality)
      }

      if (result.musicInfo && result.musicInfo.source !== currentMusicInfo.source) {
        const { default: playerAction } = await import('@/store/player/action')
        playerAction.setActualSource(result.musicInfo.source)
        if (!silent) console.log(`[online.ts] 换源成功: ${currentMusicInfo.source} -> ${result.musicInfo.source}`)
        // 换源成功时，只将URL存到实际播放平台的歌曲ID下，不污染原始歌曲缓存
        void saveMusicUrl(result.musicInfo, result.quality, result.url);
      } else {
        void saveMusicUrl(currentMusicInfo, result.quality, result.url);
      }
      return result.url;
    } catch (apiError) {
      if (!silent) console.log(`[online.ts] 插件失败: ${(apiError as any)?.message || apiError}`)
      await invalidateMusicUrl(currentMusicInfo, targetQuality)
      throw apiError;
    }
  }

  if (musicInfo.source == 'wy' && settingState.setting['common.wy_cookie']) {
    try {
      const { url } = await wySdk.cookie.getMusicUrl(currentMusicInfo, targetQuality).promise;
      if (url) {
        const { default: playerAction } = await import('@/store/player/action')
        playerAction.setPlayQuality(targetQuality)
        void saveMusicUrl(currentMusicInfo, targetQuality, url);
        if (currentMusicInfo.id !== musicInfo.id) void saveMusicUrl(musicInfo, targetQuality, url);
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
    if (returnedQuality && returnedQuality !== targetQuality) {
      const { default: playerAction } = await import('@/store/player/action')
      playerAction.setPlayQuality(returnedQuality)
    }

    if (targetMusicInfo && targetMusicInfo.source !== currentMusicInfo.source) {
      const { default: playerAction } = await import('@/store/player/action')
      playerAction.setActualSource(targetMusicInfo.source)
      if (!silent) console.log(`[online.ts] 换源成功: ${currentMusicInfo.source} -> ${targetMusicInfo.source}`)
      // 换源成功时，只将URL存到实际播放平台的歌曲ID下
      if (!isFromCache) void saveMusicUrl(targetMusicInfo, returnedQuality, url)
    } else {
      if (targetMusicInfo.id != currentMusicInfo.id && !isFromCache)
        void saveMusicUrl(targetMusicInfo, returnedQuality, url)
      void saveMusicUrl(currentMusicInfo, returnedQuality, url)
    }
    if (currentMusicInfo.id !== musicInfo.id) void saveMusicUrl(musicInfo, returnedQuality, url)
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
