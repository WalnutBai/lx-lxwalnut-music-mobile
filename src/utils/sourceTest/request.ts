import { getMusicQualityInfo } from '@/utils/musicSdk/wy/quality_detail'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/qs/musicDetail.js'
import { getMusicUrl } from '@/core/music/online'
import type { SourceId } from './constants'

export const buildMusicInfo = (songInfo: any, sourceId: SourceId): any => {
  const songName =
    songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
  const songSinger =
    songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
  const songId = songInfo.songmid || songInfo.id || songInfo.songId || songInfo.musicId || ''

  return {
    id: `${sourceId}_${songId}`,
    name: songName,
    singer: songSinger,
    source: sourceId,
    hash: songInfo.hash || '',
    copyrightId: songInfo.copyrightId || '',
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

export const buildOldMusicInfo = (songInfo: any, sourceId: SourceId, musicInfoForApi: any): any => {
  const songName =
    songInfo.name || songInfo.songName || songInfo.title || songInfo.filename || '未知歌曲'
  const songSinger =
    songInfo.singer || songInfo.artist || songInfo.artists || songInfo.artistName || '未知歌手'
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
 * 汽水的聚合搜索不返回文件大小，音源测试里的「预期大小」一直是空的。
 * 打开测试时用 seo_track 的 video_list[].video_meta.size 回填内置档位
 * （320k=highest / 128k=higher），再同步到测试用的两份 musicInfo。
 */
export const enrichQsQuality = async (oldMusicInfo: any, musicInfoForApi: any) => {
  try {
    const detailed = await fetchAndApplyDetailedQuality(musicInfoForApi, true)
    const qualitys = detailed?.meta?.qualitys
    const _qualitys = detailed?.meta?._qualitys
    if (!Array.isArray(qualitys) || !qualitys.length || !_qualitys) return

    oldMusicInfo.types = qualitys
    oldMusicInfo._types = _qualitys
    oldMusicInfo.meta = { ...(oldMusicInfo.meta || {}), qualitys, _qualitys }
    musicInfoForApi.meta = { ...(musicInfoForApi.meta || {}), qualitys, _qualitys }
  } catch {}
}

export const getMusicUrlWithTimeout = async (
  musicInfoForApi: any,
  quality: string,
  timeoutMs: number
): Promise<string> => {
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
