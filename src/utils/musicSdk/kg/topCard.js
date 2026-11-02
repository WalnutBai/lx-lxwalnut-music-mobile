import { httpFetch } from '../../request'
import { stringMd5 } from 'react-native-quick-md5'
import { formatPlayTime } from '../../index'
import { getBatchMusicQualityInfo } from './quality_detail'
import { signAndroidParams, getDeviceInfo, buildHeaders, SIGN_SALT } from './utils/shared'
import settingState from '@/store/setting/state'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'

const FAKEM = '60f7ebf1f812edbac3c63a7310001701760f'
const U_INFO = 'a0c35cd40af564444b5584c2754dedec'

export const CARD_IDS = [1, 2, 3, 4, 6]

export const CARD_NAMES = {
  1: '精选好歌',
  2: '怀旧金曲',
  3: '热门精选',
  4: '小众宝藏',
  6: 'VIP 推荐',
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
const transformSong = (item, index) => {
  try {
    const hash = item.hash || item.audio_info?.hash || ''
    const audioId = item.audio_id || item.audio_info?.audio_id || 0
    const songname = item.songname || item.audio_info?.songname || item.name || ''
    const singername = item.author_name || item.singername || item.audio_info?.singername || ''
    const albumName = item.album_name || item.audio_info?.album_name || ''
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

    return {
      id: `kg__${hash}`,
      name: songname,
      singer: singername,
      source: 'kg',
      interval: duration ? formatPlayTime(duration) : '',
      img: img ? img.replace('{size}', '400') : '',
      albumName,
      albumId: String(albumId),
      songmid: String(audioId),
      hash,
      mixSongId: mixsongid,
      types: [{ type: '128k', size: null }],
      _types: { '128k': { size: null } },
      typeUrl: {},
      meta: {
        songId: String(audioId),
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
    console.error(`[KG TopCard] transformSong[${index}] failed:`, e.message)
    return null
  }
}

export const transformSongList = async (rawList) => {
  if (!rawList || !Array.isArray(rawList)) return []
  const songList = rawList.map((item, i) => transformSong(item, i)).filter(Boolean)
  const hashList = songList.map((s) => s.hash).filter(Boolean)
  let qualityInfoMap = {}
  try {
    qualityInfoMap = await getBatchMusicQualityInfo(hashList).promise
  } catch (error) {
    console.error(`[KG TopCard] getBatchMusicQualityInfo failed:`, error.message)
  }
  return songList.map((song) => {
    const qi = qualityInfoMap[song.hash]
    if (!qi) return song
    return {
      ...song,
      types: qi.types,
      _types: qi._types,
      meta: { ...song.meta, qualitys: qi.types, _qualitys: qi._types },
    }
  })
}

// ---------------------------------------------------------------------------
// = MD5(appid + SALT + clientver + clienttime)
// ---------------------------------------------------------------------------
const computeKey = (appid, clientver, clienttime) =>
  stringMd5(`${appid}${SIGN_SALT}${clientver}${clienttime}`)

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
export default {
  async getCardSongs(cardId, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const device = getDeviceInfo()
      const clienttime = Math.floor(Date.now() / 1000)
      const appid = '1005'
      const clientver = '20489'

      const key = computeKey(appid, clientver, clienttime)
      const body = {
        appid,
        clientver,
        platform: 'android',
        clienttime,
        userid: Number(device.userid) || 0,
        key,
        fakem: FAKEM,
        area_code: 1,
        mid: device.mid,
        uuid: '-',
        client_playlist: [],
        u_info: U_INFO,
      }
      const bodyStr = JSON.stringify(body)

      const paramsMap = {
        dfid: device.dfid || '-',
        mid: device.mid,
        uuid: '-',
        appid,
        clientver,
        clienttime,
        card_id: cardId,
        fakem: FAKEM,
        area_code: 1,
        platform: 'ios',
      }
      if (device.token) paramsMap['token'] = device.token
      const userId = Number(device.userid) || 0
      if (userId !== 0) paramsMap['userid'] = userId

      const sig = signAndroidParams(paramsMap, bodyStr)

      const url = 'https://gateway.kugou.com/singlecardrec.service/v1/single_card_recommend'

      const { body: resp } = await httpFetch(url, {
        method: 'POST',
        headers: {
          ...buildHeaders(),
          'Content-Type': 'application/json',
          dfid: device.dfid || '-',
          mid: device.mid,
          clienttime: String(clienttime),
          Cookie: `mid=${device.mid}`,
        },
        params: { ...paramsMap, signature: sig },
        body,
      }).promise

      if (resp?.status !== 1 && resp?.error_code !== 0) {
        const cookie = settingState.setting['common.kg_cookie']
        if (cookie) markCookieExpired('kg', stringMd5(cookie), '酷狗 Cookie 已过期或未设置')
        throw new Error(`API error: ${resp?.error_code || 'unknown'}`)
      }

      const songs = resp?.data?.song_list || []
      return await transformSongList(songs)
    } catch (e) {
      if (retryNum < 2) return this.getCardSongs(cardId, retryNum + 1)
      throw e
    }
  },
}
