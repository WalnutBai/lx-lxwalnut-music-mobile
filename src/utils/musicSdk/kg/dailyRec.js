/**
 * KuGou Music daily recommendation API
 * Includes: song recommendations, daily recommendations, new songs
 */
import { httpFetch } from '../../request'
import { stringMd5 } from 'react-native-quick-md5'
import { formatPlayTime } from '../../index'
import { getBatchMusicQualityInfo } from './quality_detail'
import {
  signAndroidParams,
  getDeviceInfo,
  getRecommendationDeviceInfo,
  buildHeaders,
} from './utils/shared'
import settingState from '@/store/setting/state'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'

// Transform song to app format
const transformSong = (item, index) => {
  try {
    const hash = item.hash || item.audio_info?.hash || ''
    const audioId = item.audio_id || item.audio_info?.audio_id || 0
    const songname = item.songname || item.audio_info?.songname || item.name || ''
    const singername = item.author_name || item.singername || item.audio_info?.singername || ''
    const albumName =
      item.album_name ||
      item.audio_info?.album_name ||
      item.album_info?.album_name ||
      item.audio_info?.album_info?.album_name ||
      ''
    const albumId = item.album_id || item.audio_info?.album_id || ''
    const rawDuration =
      item.time_length ||
      item.timelength ||
      item.timelen ||
      item.duration ||
      item.audio_info?.timelength ||
      item.audio_info?.duration ||
      0
    const duration = rawDuration > 10000 ? Math.floor(rawDuration / 1000) : rawDuration
    let img =
      item.sizable_cover ||
      item.image ||
      item.audio_info?.image ||
      item.album_sizable_cover ||
      item.album_info?.sizable_cover ||
      item.trans_param?.union_cover ||
      ''
    if (!img && hash) {
      img = `https://imge.kugou.com/stdmusic/{size}/${hash.substring(0, 8)}.jpg`
    }
    const mixsongid = item.mixsongid || item.audio_info?.mixsongid || 0
    /*
      Some daily-recommend rows carry no audio_id at all. Falling back to the
      hash keeps ids unique; otherwise every row became "0" and the feed
      de-duplication kept only one song.
    */
    const resolvedSongId = String(audioId || hash || '')

    return {
      id: `kg__${hash}`,
      name: songname,
      singer: singername,
      source: 'kg',
      interval: duration ? formatPlayTime(duration) : '',
      img: img ? img.replace('{size}', '400') : '',
      albumName,
      albumId: String(albumId),
      songmid: resolvedSongId,
      hash,
      mixSongId: mixsongid,
      types: [{ type: '128k', size: null }],
      _types: { '128k': { size: null } },
      typeUrl: {},
      meta: {
        songId: resolvedSongId,
        albumName,
        albumId: String(albumId),
        picUrl: img ? img.replace('{size}', '400') : '',
        qualitys: [{ type: '128k', size: null }],
        _qualitys: { '128k': { size: null } },
        hash,
        mixsongid,
      },
    }
  } catch (e) {
    console.error(`[KG DailyRec] transformSong[${index}] failed:`, e.message)
    return null
  }
}

const transformSongList = async (rawList) => {
  if (!rawList || !Array.isArray(rawList)) return []

  const songList = rawList.map((item, i) => transformSong(item, i)).filter(Boolean)

  const hashList = songList.map((song) => song.hash).filter(Boolean)
  let qualityInfoMap = {}
  try {
    qualityInfoMap = await getBatchMusicQualityInfo(hashList).promise
  } catch (error) {
    console.error(`[KG DailyRec] getBatchMusicQualityInfo failed:`, error.message)
  }

  return songList.map((song) => {
    const qualityInfo = qualityInfoMap[song.hash]
    if (!qualityInfo) return song

    return {
      ...song,
      types: qualityInfo.types,
      _types: qualityInfo._types,
      meta: {
        ...song.meta,
        qualitys: qualityInfo.types,
        _qualitys: qualityInfo._types,
      },
    }
  })
}

export default {
  /**
   * Song recommendations (personalized)
   */
  async getRecommendSongs(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    const cookie = settingState.setting['common.kg_cookie']
    try {
      const device = getRecommendationDeviceInfo()

      const clienttime = Math.floor(Date.now() / 1000)
      const paramsMap = {
        dfid: device.dfid,
        mid: device.mid,
        uuid: '-',
        appid: '1005',
        clientver: '20489',
        clienttime,
        platform: 'ios',
        userid: Number(device.userid) || 0,
      }
      const sig = signAndroidParams(paramsMap, '')

      const url = `https://gateway.kugou.com/everyday_song_recommend`

      const { body, statusCode } = await httpFetch(url, {
        method: 'POST',
        headers: {
          ...buildHeaders(),
          'x-router': 'everydayrec.service.kugou.com',
          dfid: device.dfid,
          mid: device.mid,
          clienttime: String(clienttime),
          Cookie: cookie || `mid=${device.mid}`,
        },
        params: { ...paramsMap, signature: sig },
      }).promise

      if (body?.status !== 1 && body?.error_code !== 0) {
        if (cookie && cookie === settingState.setting['common.kg_cookie'])
          markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
        throw new Error(`API错误: ${body?.error_code} ${body?.error || ''}`)
      }

      const songs = body?.data?.song_list || body?.data?.songs || body?.data?.list || []

      return transformSongList(songs)
    } catch (e) {
      if (retryNum < 2 && cookie === settingState.setting['common.kg_cookie'])
        return this.getRecommendSongs(retryNum + 1)
      throw e
    }
  },

  /**
   * Daily recommendations
   */
  async getEverydayRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    const cookie = settingState.setting['common.kg_cookie']
    try {
      const device = getDeviceInfo()

      const clienttime = Math.floor(Date.now() / 1000)
      const defaultParams = {
        dfid: device.dfid,
        mid: device.mid,
        uuid: '-',
        appid: '1005',
        clientver: '20489',
        clienttime,
      }
      const paramsMap = { ...defaultParams, platform: 'ios' }
      const sig = signAndroidParams(paramsMap, '')

      const url = `https://gateway.kugou.com/everyday_song_recommend`

      const { body, statusCode } = await httpFetch(url, {
        method: 'POST',
        headers: {
          ...buildHeaders(),
          'x-router': 'everydayrec.service.kugou.com',
          'Content-Type': 'application/json',
          dfid: device.dfid,
          mid: device.mid,
          clienttime: String(clienttime),
          Cookie: cookie || `mid=${device.mid}`,
        },
        params: { ...paramsMap, signature: sig },
      }).promise

      if (body?.status !== 1 && body?.error_code !== 0) {
        if (cookie && cookie === settingState.setting['common.kg_cookie'])
          markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
        throw new Error(`API错误: ${body?.error_code} ${body?.error || ''}`)
      }

      const songs = body?.data?.song_list || body?.data?.songs || body?.data?.list || []

      return transformSongList(songs)
    } catch (e) {
      if (retryNum < 2 && cookie === settingState.setting['common.kg_cookie'])
        return this.getEverydayRecommend(retryNum + 1)
      throw e
    }
  },

  /**
   * New song express
   */
  async getNewSongs(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const device = getDeviceInfo()

      const clienttime = Math.floor(Date.now() / 1000)
      const paramsMap = {
        dfid: device.dfid,
        mid: device.mid,
        uuid: '-',
        appid: '1005',
        clientver: '20489',
        clienttime,
        // Match httpFetch, which omits empty query parameters.
        ...(device.token ? { token: device.token } : {}),
        userid: Number(device.userid) || 0,
      }
      const dataMap = {
        rank_id: 21608,
        userid: Number(device.userid) || 0,
        page: 1,
        pagesize: 30,
        tags: [],
      }
      const dataStr = JSON.stringify(dataMap)
      const sig = signAndroidParams(paramsMap, dataStr)

      const url = `https://gateway.kugou.com/musicadservice/container/v1/newsong_publish`

      const { body, statusCode } = await httpFetch(url, {
        method: 'POST',
        headers: {
          ...buildHeaders(),
          'Content-Type': 'application/json',
          dfid: device.dfid || '-',
          mid: device.mid || 'undefined',
          clienttime: String(clienttime),
          Cookie: settingState.setting['common.kg_cookie'] || `mid=${device.mid || 'undefined'}`,
        },
        params: { ...paramsMap, signature: sig },
        body: dataMap,
      }).promise

      if (body?.status !== 1 && body?.error_code !== 0) {
        const cookie = settingState.setting['common.kg_cookie']
        if (cookie)
          markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置，请前往设置更新')
        throw new Error(`API错误: ${body?.error_code} ${body?.error || ''}`)
      }

      const songs = Array.isArray(body?.data)
        ? body.data
        : body?.data?.songs || body?.data?.song_list || []

      return transformSongList(songs)
    } catch (e) {
      if (retryNum < 2) return this.getNewSongs(retryNum + 1)
      throw e
    }
  },
}
