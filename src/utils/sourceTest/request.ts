import musicSdk from '@/utils/musicSdk'
import { getMusicQualityInfo } from '@/utils/musicSdk/wy/quality_detail'
import { getMusicUrl } from '@/core/music/online'
import { clearMusicUrl, storageDataPrefix } from '@/utils/data'
import type { SourceId } from './constants'

export const SEARCH_TIMEOUT_ERROR = '__SEARCH_TIMEOUT__'

/**
 * 搜索歌曲：10 秒超时保护，超时抛 SEARCH_TIMEOUT_ERROR
 */
export const searchSongWithTimeout = async (sourceId: SourceId, keyword: string): Promise<any> => {
  const sdk = musicSdk[sourceId]
  const searchTimeoutMs = 10 * 1000
  const searchTimeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(SEARCH_TIMEOUT_ERROR)), searchTimeoutMs)
  })
  return Promise.race([
    sdk.musicSearch.search(keyword, 1, 1),
    searchTimeoutPromise,
  ])
}

/**
 * 把搜索结果第一条组装成新版播放接口所需的 musicInfo
 */
export const buildMusicInfo = (songInfo: any, sourceId: SourceId): any => {
  const songName = songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
  const songSinger = songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
  const songId = songInfo.songmid || songInfo.id || songInfo.songId || songInfo.musicId || ''

  return {
    id: `${sourceId}_${songId}`,
    name: songName,
    singer: songSinger,
    source: sourceId,
    interval: songInfo.interval || '',
    alias: songInfo.alias || '',
    albumName: songInfo.albumName || songInfo.album || '',
    albumId: songInfo.albumId || '',
    img: songInfo.img || songInfo.pic || '',
    lrc: songInfo.lrc || null,
    typeUrl: songInfo.typeUrl || {},
    meta: {
      songId: songId,
      songmid: songId,
      albumName: songInfo.albumName || songInfo.album || '',
      albumId: songInfo.albumId || '',
      picUrl: songInfo.img || songInfo.pic || '',
      qualitys: songInfo.types || [],
      _qualitys: songInfo._types || {},
      fee: songInfo.fee || 0,
      noCopyrightRcmd: songInfo.noCopyrightRcmd || null,
      originCoverType: songInfo.originCoverType || 0,
      mv: songInfo.mv || 0,
      strMediaMid: songInfo.strMediaMid || '',
      albumMid: songInfo.albumMid || '',
      vid: songInfo.vid || '',
      hash: songInfo.hash || '',
      copyrightId: songInfo.copyrightId || '',
      lrcUrl: songInfo.lrcUrl || '',
      mrcUrl: songInfo.mrcUrl || '',
      trcUrl: songInfo.trcUrl || '',
      ...songInfo.meta,
    },
    artists: songInfo.artists || [],
  }
}

/**
 * 组装旧版播放接口所需的 musicInfo（带 types/_types 元数据）
 */
export const buildOldMusicInfo = (songInfo: any, sourceId: SourceId, musicInfoForApi: any): any => {
  const songName = songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
  const songSinger = songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
  const songId = songInfo.songmid || songInfo.id || songInfo.songId || songInfo.musicId || ''

  return {
    name: songName,
    singer: songSinger,
    songmid: songId,
    source: sourceId,
    interval: songInfo.interval || '',
    albumName: songInfo.albumName || songInfo.album || '',
    img: songInfo.img || songInfo.pic || '',
    typeUrl: songInfo.typeUrl || {},
    types: songInfo.types || [],
    _types: songInfo._types || {},
    meta: musicInfoForApi.meta,
    ...songInfo,
  }
}

/**
 * 网易云特殊处理：调用音质详情接口补全 _types/types 元数据
 */
export const enrichWyQuality = async (oldMusicInfo: any, songId: string) => {
  try {
    const qualityInfo = getMusicQualityInfo(songId)
    const result = await qualityInfo.requestObj.promise
    if (result && Object.keys(result._types).length > 0) {
      for (const [q, info] of Object.entries(result._types)) {
        oldMusicInfo._types[q] = info
        oldMusicInfo.meta._qualitys[q] = info
        if (!oldMusicInfo.types.some((t: any) => t.type === q)) {
          oldMusicInfo.types.push({ type: q, size: (info as any).size })
          oldMusicInfo.meta.qualitys.push({ type: q, size: (info as any).size })
        }
      }
    }
  } catch {}
}

/**
 * 获取指定音质播放链接，带超时保护（超时抛错，文案含秒数）
 */
export const getMusicUrlWithTimeout = async (musicInfoForApi: any, quality: string, timeoutMs: number): Promise<string> => {
  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error(`音质请求超时(${timeoutMs / 1000}秒)`)), timeoutMs)
  })
  return Promise.race([
    getMusicUrl({
      musicInfo: musicInfoForApi,
      quality,
      isRefresh: true,
      allowToggleSource: false,
      silent: true,
    }),
    timeoutPromise,
  ])
}

/**
 * 清缓存后重新获取播放链接（用于 URL 过期场景重试）
 */
export const clearUrlCacheAndRetry = async (musicInfoForApi: any, quality: string): Promise<string> => {
  await clearMusicUrl([`${storageDataPrefix.musicUrl}${musicInfoForApi.id}_${quality}`])
  const newUrl = await getMusicUrl({
    musicInfo: musicInfoForApi,
    quality,
    isRefresh: true,
    allowToggleSource: false,
    silent: true,
  })
  return newUrl
}
