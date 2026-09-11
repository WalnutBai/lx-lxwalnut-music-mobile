import { httpFetch } from '../../request'
import settingState from "@/store/setting/state"
import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '@/utils/musicSdk/utils'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'
import { stringMd5 } from 'react-native-quick-md5'
import songList from './songList'
import { zzcSign } from './utils/crypto'
import { parseQQCookieCredential, buildQQComm, getQQAuthContext } from './login'
import { txLog } from '@/utils/txLog'

const buildComm = () => {
  return {
    cv: 1602,
    ct: 20,
  }
}

// 判断当前 Cookie 是否为 musickey 体系（手机号登录），且没有 skey（即无法走网页版 wk_v15 请求）。
const isMusickeyOnly = (cookie) => {
  const credential = parseQQCookieCredential(cookie)
  if (!credential) return false
  const hasSkey = /(?:^|;)\s*(skey|p_skey)=/.test(cookie || '')
  return !hasSkey
}

// 设备/qimei 上下文复用 login.ts 的共享缓存（getQQAuthContext），不再各自维护一份。

/**
 * App 版签名请求（musickey 体系专用）：
 * comm 注入 qq/authst/tmeLoginType（buildQQComm 会带上），POST 到 musicu.fcg 并 zzc 签名。
 * 用于替代网页版 wk_v15 GET 请求（网页版依赖 Cookie 里的 skey，手机号登录没有 skey）。
 */
const signedCgi = async (module, method, param, extraComm = {}) => {
  const cookie = settingState.setting['common.tx_cookie'] || ''
  const credential = parseQQCookieCredential(cookie)
  const { device, qimei } = await getQQAuthContext()
  const payload = {
    comm: { ...buildQQComm(device, qimei, credential || undefined), ...extraComm },
    req_0: { module, method, param },
  }
  txLog.info('=== [QQ][dailyRec]App版签名请求 ===', {
    module,
    method,
    comm: JSON.stringify(payload.comm),
    param: JSON.stringify(param),
    hasCredential: Boolean(credential),
  })
  const sign = await zzcSign(JSON.stringify(payload))
  const { body, statusCode } = await httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'post',
    params: { sign, _: String(Date.now()) },
    body: payload,
  }).promise
  txLog.info('=== [QQ][dailyRec]App版签名请求响应 ===', {
    module,
    method,
    statusCode,
    outerCode: body?.code,
    innerCode: body?.req_0?.code,
    response: JSON.stringify(body),
  })
  return { body, statusCode }
}

const transformSong = (item, index) => {
  try {
    const singer = formatSingerName(item.singer, 'name')
    const albumName = item.album?.name || ''
    const albumMid = item.album?.mid || ''
    
    let img = ''
    if (albumName && albumName !== '空') {
      img = `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumMid}.jpg`
    } else if (item.singer?.length) {
      img = `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg`
    }
    
    const qualitys = [{ type: '128k', size: null }]
    const _qualitys = { '128k': { size: null } }

    const file = item.file
    if (file) {
      if (file.size_128mp3 !== 0) {
        qualitys[0] = { type: '128k', size: sizeFormate(file.size_128mp3) }
        _qualitys['128k'] = { size: sizeFormate(file.size_128mp3) }
      }
      if (file.size_320mp3 !== 0) {
        qualitys.push({ type: '320k', size: sizeFormate(file.size_320mp3) })
        _qualitys['320k'] = { size: sizeFormate(file.size_320mp3) }
      }
      if (file.size_flac !== 0) {
        qualitys.push({ type: 'flac', size: sizeFormate(file.size_flac) })
        _qualitys.flac = { size: sizeFormate(file.size_flac) }
      }
      if (file.size_hires !== 0) {
        qualitys.push({ type: 'hires', size: sizeFormate(file.size_hires) })
        _qualitys.hires = { size: sizeFormate(file.size_hires) }
      }
      if (file.size_new?.[1] !== 0) {
        qualitys.push({ type: 'atmos', size: sizeFormate(file.size_new[1]) })
        _qualitys.atmos = { size: sizeFormate(file.size_new[1]) }
      }
      if (file.size_new?.[2] !== 0) {
        qualitys.push({ type: 'atmos_plus', size: sizeFormate(file.size_new[2]) })
        _qualitys.atmos_plus = { size: sizeFormate(file.size_new[2]) }
      }
      if (file.size_new?.[0] !== 0) {
        qualitys.push({ type: 'master', size: sizeFormate(file.size_new[0]) })
        _qualitys.master = { size: sizeFormate(file.size_new[0]) }
      }
    }
    
    return {
      id: 'tx_' + item.mid,
      name: item.title || item.name || '',
      singer,
      source: 'tx',
      interval: item.interval != null ? formatPlayTime(item.interval) : '',
      meta: {
        songId: item.mid,
        albumName,
        albumId: albumMid,
        picUrl: img,
        qualitys,
        _qualitys,
        strMediaMid: file?.media_mid || '',
        id: item.id,
        albumMid,
        vid: item.mv?.vid || '',
      },
    }
  } catch (error) {
    console.error(`[TX DailyRec] transformSong[${index}] failed:`, error.message)
    return null
  }
}

const transformSongList = (rawList) => {
  if (!rawList || !Array.isArray(rawList)) return []
  
  return rawList
    .map((item, index) => transformSong(item, index))
    .filter(Boolean)
}

export default {
  _requestObj: null,

  async getHomeFeed(page = 1, direction = 0, sNum = 0, vCache = [], retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = {
        direction,
        page,
        s_num: sNum,
        v_cache: vCache,
      }

      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        // musickey 体系：网页版 wk_v15 依赖 skey，改走 App 版 POST + 签名。
        ;({ body, statusCode } = await signedCgi('music.recommend.RecommendFeed', 'get_recommend_feed', param))
      } else {
        const payload = {
          comm: buildComm(),
          req_0: {
            module: 'music.recommend.RecommendFeed',
            method: 'get_recommend_feed',
            param,
          },
        }
        const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
        ;({ body, statusCode } = await httpFetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Referer': 'https://y.qq.com/',
            'Cookie': cookie || '',
          },
        }).promise)
      }

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }
      
      if (body.code === 1000) {
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const data = body.req_0?.data
      if (!data) {
        throw new Error('返回数据为空')
      }
      
      const vShelf = data.v_shelf || []
      const playlists = []
      
      vShelf.forEach((shelf) => {
        const vNiche = shelf.v_niche || []
        vNiche.forEach((niche) => {
          const vCard = niche.v_card || []
          vCard.forEach((card) => {
            if (card.type === 500 || card.type === 700) {
              playlists.push({
                id: String(card.id),
                name: card.title,
                cover: card.cover || 'https://y.gtimg.cn/mediastyle/y/img/cover_qzone_130.jpg',
                playCount: card.cnt || 0,
                source: 'tx',
                cardType: card.type,
              })
            }
          })
        })
      })
      
      return { list: playlists, source: 'tx' }
    } catch (error) {
      return this.getHomeFeed(page, direction, sNum, vCache, retryNum + 1)
    }
  },

  async getGuessRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = {
        id: 99,
        num: 5,
        from: 0,
        scene: 0,
        song_ids: [],
      }

      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        // musickey 体系（手机号登录）：网页版 wk_v15 依赖 skey，拿不到个性化推荐，
        // 改走 App 版 POST + 签名 + comm 注入 qq/authst/tmeLoginType。
        ;({ body, statusCode } = await signedCgi('music.radioProxy.MbTrackRadioSvr', 'get_radio_track', param))
      } else {
        const payload = {
          comm: buildComm(),
          req_0: {
            module: 'music.radioProxy.MbTrackRadioSvr',
            method: 'get_radio_track',
            param,
          },
        }
        const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
        ;({ body, statusCode } = await httpFetch(url, {
          headers: {
            'Cookie': cookie || '',
          },
        }).promise)
      }

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }
      
      if (body.code === 1000) {
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const reqData = body.req_0?.data
      const tracks = reqData?.tracks || []
      
      if (tracks.length === 0) {
        const altTracks = reqData?.songlist || reqData?.songs || reqData?.list || []
        if (altTracks.length > 0) {
          return { list: transformSongList(altTracks), source: 'tx' }
        }
        throw new Error('返回歌曲列表为空')
      }
      
      return { list: transformSongList(tracks), source: 'tx' }
    } catch (error) {
      if (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期')) {
        return Promise.reject(error)
      }
      return this.getGuessRecommend(retryNum + 1)
    }
  },

  async getDailyRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    const cookie = settingState.setting['common.tx_cookie']
    if (!cookie) throw new Error('未设置QQ音乐Cookie')

    // musickey 体系（手机号登录）没有 skey，抓 Mac 首页（依赖 skey）拿不到「今日私享」，
    // 回退到 App 版「猜你喜欢」（get_radio_track，每日推荐本质即个性化推荐）。
    if (isMusickeyOnly(cookie)) {
      txLog.info('=== [QQ][dailyRec]getDailyRecommend 走 musickey 体系，回退到猜你喜欢 ===')
      return this.getGuessRecommend(retryNum)
    }

    try {
      // 1. 抓取 QQ Music Mac 首页，提取「今日私享」歌单 ID
      const pageResult = await httpFetch('https://c.y.qq.com/node/musicmac/v6/index.html', {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Cookie': cookie,
        },
        dataType: 'raw',
      }).promise

      const html = typeof pageResult.body === 'string' ? pageResult.body : String(pageResult.body)

      // 解析：找包含"今日私享"的 playlist__item，提取 data-rid
      const itemRegex = /<div[^>]*class="[^"]*playlist__item[^"]*"[^>]*>[\s\S]*?<div[^>]*class="[^"]*playlist__name[^"]*"[^>]*>今日私享<\/div>[\s\S]*?<a[^>]*data-rid="(\d+)"[^>]*>/i
      const itemMatch = html.match(itemRegex)
      let playlistId = itemMatch ? itemMatch[1] : ''

      // 备选匹配：直接从 a 标签找 data-rid + 今日私享文字
      if (!playlistId) {
        const altRegex = /<a[^>]*data-rid="(\d+)"[^>]*>[\s\S]{0,200}今日私享[\s\S]{0,200}<\/a>/i
        const altMatch = html.match(altRegex)
        if (altMatch) playlistId = altMatch[1]
      }

      if (!playlistId) {
        throw new Error('未找到今日私享歌单')
      }

      // 2. 获取歌单歌曲详情
      const detail = await songList.getListDetail(playlistId, 1)
      const songs = detail?.list ?? []

      if (!songs.length) throw new Error('今日私享歌单为空')

      return { list: songs, source: 'tx' }
    } catch (error) {
      if (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期')) {
        return Promise.reject(error)
      }
      return this.getDailyRecommend(retryNum + 1)
    }
  },

  async getRadarRecommend(page = 1, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const payload = {
        comm: buildComm(),
        req_0: {
          module: 'music.recommend.TrackRelationServer',
          method: 'GetRadarSong',
          param: {
            Page: page,
            ReqType: 0,
            FavSongs: [],
            EntranceSongs: [],
          },
        },
      }

      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

      const cookie = settingState.setting['common.tx_cookie']
      const { body, statusCode } = await httpFetch(url).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }

      if (body.code === 1000) {
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const reqData = body.req_0?.data

      let songs = []
      if (reqData?.VecSongs?.length) {
        songs = reqData.VecSongs.map(item => item.Track)
      } else if (reqData?.songs?.length) {
        songs = reqData.songs
      } else if (reqData?.songlist?.length) {
        songs = reqData.songlist
      }

      if (songs.length === 0) {
        throw new Error('返回歌曲列表为空')
      }

      return {
        list: transformSongList(songs),
        hasMore: reqData?.HasMore || false,
        recommendSongIds: reqData?.RecommendSongIds || [],
        baseSongIds: reqData?.BaseSongIds || [],
      }
    } catch (error) {
      if (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期')) {
        return Promise.reject(error)
      }
      return this.getRadarRecommend(page, retryNum + 1)
    }
  },

  async getRecommendSonglist(page = 1, num = 25, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const payload = {
        comm: buildComm(),
        req_0: {
          module: 'music.playlist.PlaylistSquare',
          method: 'GetRecommendFeed',
          param: {
            From: num * (page - 1),
            Size: num,
          },
        },
      }

      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

      const { body, statusCode } = await httpFetch(url).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }
      
      if (body.code === 1000) {
        const cookie = settingState.setting['common.tx_cookie']
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const data = body.req_0?.data || {}
      let songlists = []

      if (data.List?.length) {
        songlists = data.List.map((item) => {
          try {
            const playlist = item.Playlist || item
            const basic = playlist.basic || playlist
            return {
              id: basic.id || basic.tid,
              title: basic.title || basic.name || '',
              picurl: basic.cover?.default_url || basic.cover?.url || '',
              songnum: basic.song_cnt || 0,
              listennum: basic.play_cnt || 0,
              creator_nick: basic.creator?.nick || '',
              desc: '',
              time: '',
              source: 'tx',
            }
          } catch (e) {
            return null
          }
        }).filter(Boolean)
      }
      
      if (!songlists.length && data.v_playlist?.length) {
        songlists = data.v_playlist.map(item => ({
          id: String(item.tid),
          title: item.title || item.name || '',
          picurl: item.cover_url_medium || item.coverUrl || '',
          songnum: item.song_cnt || 0,
          listennum: item.access_num || 0,
          creator_nick: item.creator_info?.nick || '',
          desc: '',
          time: '',
          source: 'tx',
        }))
      }

      return {
        songlists,
        hasMore: data.HasMore || false,
        fromLimit: data.FromLimit || 0,
        msg: data.Msg || '',
      }
    } catch (error) {
      if (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期')) {
        return Promise.reject(error)
      }
      return this.getRecommendSonglist(page, num, retryNum + 1)
    }
  },

  async getRecommendNewsong(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const payload = {
        comm: buildComm(),
        req_0: {
          module: 'newsong.NewSongServer',
          method: 'get_new_song_info',
          param: { type: 5 },
        },
      }

      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

      const { body, statusCode } = await httpFetch(url).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }
      
      if (body.code === 1000) {
        const cookie = settingState.setting['common.tx_cookie']
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const reqData = body.req_0?.data
      let songlist = reqData?.songlist || []
      if (!songlist.length && reqData?.songs?.length) {
        songlist = reqData.songs
      }
      
      if (songlist.length === 0) {
        throw new Error('返回歌曲列表为空')
      }
      
      return {
        list: transformSongList(songlist),
        lan: reqData?.lan || '',
        retMsg: reqData?.ret_msg || '',
        type: reqData?.type || 0,
        lanlist: reqData?.lanlist || [],
        songTags: reqData?.songTagInfoList || [],
      }
    } catch (error) {
      if (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期')) {
        return Promise.reject(error)
      }
      return this.getRecommendNewsong(retryNum + 1)
    }
  },

  async getSimilarSongs(songMid, limit = 30, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      
      const payload = {
        comm: buildComm(),
        req_0: {
          module: 'music.recommend.TrackRelationServer',
          method: 'GetSimilarSongs',
          param: {
            songid: parseInt(songMid, 10) || songMid,
          },
        },
      }

      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

      const { body, statusCode } = await httpFetch(url, {
        headers: {
          'Cookie': cookie || '',
        },
      }).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }
      
      if (body.code === 1000) {
        if (cookie) markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const reqData = body.req_0?.data
      let songlist = reqData?.songlist || []
      if (!songlist.length && reqData?.songs?.length) {
        songlist = reqData.songs
      }

      if (!songlist.length && reqData?.song?.length) {
        songlist = reqData.song.flatMap(item => item.song || [])
      }
      
      if (!songlist.length && reqData?.vecSong?.length) {
        songlist = reqData.vecSong.map(item => item.track || item)
      }
      
      if (songlist.length === 0) {
        throw new Error('返回歌曲列表为空')
      }
      
      return transformSongList(songlist)
    } catch (error) {
      return this.getSimilarSongs(songMid, limit, retryNum + 1)
    }
  },
}