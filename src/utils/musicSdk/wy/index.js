import leaderboard from './leaderboard'
import { apis } from '../api-source'
import getLyric from './lyric'
import getMusicInfo from './musicInfo'
import musicSearch from './musicSearch'
import songList from './songList'
import hotSearch from './hotSearch'
import comment from './comment'
import dailyRec from './dailyRec'
import * as apiCookie from './api-cookie'
// import tipSearch from './tipSearch'
import artist from './artist'
import album from './album'
import extended from './extended'
import homeFeed from './homeFeed'
import { resolveQualityAlias } from '@/utils/musicSdk/utils'
import { getLogFilter } from '@/utils/debugLog'

const wy = {
  // tipSearch,
  leaderboard,
  musicSearch,
  songList,
  hotSearch,
  comment,
  artist,
  album,
  dailyRec,
  extended,
  homeFeed,
  cookie: apiCookie,
  getMusicUrl(songInfo, type) {
    const cloudSongId = songInfo?._cloudSongId || songInfo?.meta?.cloudSongId
    if (cloudSongId) {
      const requestObj = {}
      requestObj.promise = extended.getCloudMusicUrl(cloudSongId).then((url) => ({ url, type }))
      requestObj.cancelHttp = () => {}
      return requestObj
    }
    if (getLogFilter('player_quality')) {
      console.log('[LX Music SDK] Requested quality:', type)
    }
    const qualityToRequest = resolveQualityAlias('wy', type)
    return apis('wy').getMusicUrl(songInfo, qualityToRequest)
  },
  getLyric(songInfo) {
    return getLyric(songInfo.songmid)
  },
  getPic(songInfo) {
    const requestObj = getMusicInfo(songInfo.songmid)
    return requestObj.promise.then((info) => info.al.picUrl)
  },
  getMusicDetailPageUrl(songInfo) {
    return `https://music.163.com/#/song?id=${songInfo.songmid}`
  },
}

export default wy
