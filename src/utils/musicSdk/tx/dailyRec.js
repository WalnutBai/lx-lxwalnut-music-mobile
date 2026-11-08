import { httpFetch } from '../../request'
import settingState from '@/store/setting/state'
import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '@/utils/musicSdk/utils'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'
import { stringMd5 } from 'react-native-quick-md5'
import songList from './songList'
import { zzcSign } from './utils/crypto'
import {
  parseQQCookieCredential,
  buildQQComm,
  getQQAuthContext,
  qqCredentialToCookie,
} from './login'
import { txLog } from '@/utils/txLog'

const buildComm = () => {
  return {
    cv: 1602,
    ct: 20,
  }
}

const isMusickeyOnly = (cookie) => {
  const credential = parseQQCookieCredential(cookie)
  if (!credential) return false
  const hasSkey = /(?:^|;)\s*(skey|p_skey)=/.test(cookie || '')
  return !hasSkey
}

const DAILY_PLAYLIST_TITLE_RE = /每日\s*30\s*首/

const dailyCache = { key: '', list: [] }
const getTodayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const dailyCacheKey = (cookie) =>
  `${getTodayKey()}|${cookie ? `${cookie.length}:${cookie.slice(0, 8)}` : ''}`

const signedCgi = async (module, method, param, extraComm = {}) => {
  const cookie = settingState.setting['common.tx_cookie'] || ''
  const credential = parseQQCookieCredential(cookie)
  const { device, qimei } = await getQQAuthContext()
  const payload = {
    comm: { ...buildQQComm(device, qimei, credential || undefined), ...extraComm },
    req_0: { module, method, param },
  }
  const sign = await zzcSign(JSON.stringify(payload))
  let credentialCookie = ''
  if (credential) {
    credentialCookie = qqCredentialToCookie(credential)
  } else if (cookie) {
    credentialCookie = cookie
  }
  const { body, statusCode } = await httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
    method: 'post',
    params: { sign, _: String(Date.now()) },
    headers: credentialCookie ? { Cookie: credentialCookie } : {},
    body: payload,
  }).promise
  if (statusCode !== 200 || (body?.code !== undefined && body.code !== 0) || body?.req_0?.code) {
    txLog.error(
      `daily_rec_request_failed module=${module} method=${method} stage=api_response statusCode=${statusCode} outerCode=${body?.code ?? 'none'} innerCode=${body?.req_0?.code ?? 'none'} param=${JSON.stringify(param)} reason=${statusCode !== 200 ? (statusCode >= 500 ? 'http_status_5xx' : 'http_status_4xx') : 'unknown'} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
    )
  }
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
    txLog.error(`daily_rec_parse_failed stage=transform_song index=${index} reason=parse_failed`)
    return null
  }
}

const transformSongList = (rawList) => {
  if (!rawList || !Array.isArray(rawList)) return []

  return rawList.map((item, index) => transformSong(item, index)).filter(Boolean)
}

export default {
  _requestObj: null,

  async getHomeRecommendSongs(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))
    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = { direction: 0, page: 1, s_num: 0, v_cache: [] }
      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        ;({ body, statusCode } = await signedCgi(
          'music.recommend.RecommendFeed',
          'get_recommend_feed',
          param
        ))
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
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Referer: 'https://y.qq.com/',
            Cookie: cookie || '',
          },
        }).promise)
      }

      if (statusCode !== 200) throw new Error(`HTTP错误: ${statusCode}`)
      if (body.code === 1000 || body.req_0?.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }
      if (body.code !== 0) throw new Error(`API错误: code=${body.code}`)
      if (body.req_0?.code) throw new Error(`接口返回错误: req_code=${body.req_0.code}`)

      const songIds = []
      ;(body.req_0?.data?.v_shelf || []).forEach((shelf) => {
        ;(shelf.v_niche || []).forEach((niche) => {
          ;(niche.v_card || []).forEach((card) => {
            if (card.type === 200 && card.id) songIds.push(card.id)
          })
        })
      })
      if (!songIds.length) {
        // Shelf layout differs between accounts / app versions; fall back to a
        // structural scan so a layout change does not blank the whole block.
        const scan = (node) => {
          if (!node || typeof node !== 'object') return
          if (Array.isArray(node)) {
            node.forEach(scan)
            return
          }
          if (node.type === 200 && node.id) songIds.push(String(node.id))
          for (const key of Object.keys(node)) scan(node[key])
        }
        scan(body.req_0?.data)
      }
      if (!songIds.length) throw new Error('主页推荐流中没有歌曲卡')

      const tracks = []
      for (let i = 0; i < songIds.length; i += 30) {
        const chunk = songIds.slice(i, i + 30)
        const payload = {
          comm: buildComm(),
          req_0: {
            module: 'music.trackInfo.UniformRuleCtrl',
            method: 'CgiGetTrackInfo',
            param: {
              ctx: 0,
              client: 1,
              types: chunk.map(() => 0),
              modify_stamp: chunk.map(() => 0),
              ids: chunk,
            },
          },
        }
        const trackUrl = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
        ;({ body, statusCode } = await httpFetch(trackUrl).promise)
        if (statusCode !== 200) throw new Error(`HTTP错误: ${statusCode}`)
        if (body.code !== 0) throw new Error(`API错误: code=${body.code}`)
        const chunkTracks = body?.req_0?.data?.tracks || []
        if (chunkTracks.length) tracks.push(...chunkTracks)
      }
      if (!tracks.length) throw new Error('主页推荐歌曲详情为空')

      return { list: transformSongList(tracks), source: 'tx' }
    } catch (error) {
      if (
        error.message &&
        (error.message.includes('登录状态已过期') || error.message.includes('Cookie已过期'))
      ) {
        return Promise.reject(error)
      }
      console.warn(
        `[tx recommend] attempt ${retryNum + 1} failed: ${error?.message ?? String(error)}`
      )
      return this.getHomeRecommendSongs(retryNum + 1)
    }
  },

  async getHomeFeed(page = 1, direction = 0, sNum = 0, vCache = [], retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const payload = {
        comm: buildComm(),
        req_0: {
          module: 'music.recommend.RecommendFeed',
          method: 'get_recommend_feed',
          param: {
            direction,
            page,
            s_num: sNum,
            v_cache: vCache,
          },
        },
      }

      const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

      const cookie = settingState.setting['common.tx_cookie']

      const { body, statusCode } = await httpFetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Referer: 'https://y.qq.com/',
          Cookie: cookie || '',
        },
      }).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }

      if (body.code === 1000 || body.req_0?.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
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

  async getGuessRecommend(num = 30, from = 0, songIds = [], retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = {
        id: 99,
        num,
        from,
        scene: 0,
        song_ids: Array.isArray(songIds) ? songIds : [],
      }

      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        ;({ body, statusCode } = await signedCgi(
          'music.radioProxy.MbTrackRadioSvr',
          'get_radio_track',
          param
        ))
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
            Cookie: cookie || '',
          },
        }).promise)
      }

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }

      if (body.code === 1000 || body.req_0?.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      if (body.req_0?.code) {
        throw new Error(`API错误: req_0.code=${body.req_0.code}`)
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
      const message = String(error?.message ?? '')
      if (
        message.includes('登录状态已过期') ||
        message.includes('Cookie已过期') ||
        message.includes('为空')
      ) {
        return Promise.reject(error)
      }
      return this.getGuessRecommend(num, from, songIds, retryNum + 1)
    }
  },

  async findDailyPlaylistCardId() {
    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = { direction: 0, page: 1, s_num: 0, v_cache: [] }

      let body
      if (isMusickeyOnly(cookie)) {
        ;({ body } = await signedCgi('music.recommend.RecommendFeed', 'get_recommend_feed', param))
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
        ;({ body } = await httpFetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Referer: 'https://y.qq.com/',
            Cookie: cookie || '',
          },
        }).promise)
      }

      if (!body || body.code !== 0) return ''

      /*
        A matching shelf card may expose the playlist id in several places
        (`id`, `dissid`, or nested extra info). Collect every candidate so the
        caller can pick the one that actually resolves to a full playlist.
      */
      const ids = []
      const pushId = (value) => {
        const id = String(value ?? '').trim()
        if (/^\d{6,}$/.test(id) && !ids.includes(id)) ids.push(id)
      }
      const shelves = body.req_0?.data?.v_shelf || []
      for (const shelf of shelves) {
        for (const niche of shelf.v_niche || []) {
          for (const card of niche.v_card || []) {
            if (!DAILY_PLAYLIST_TITLE_RE.test(String(card?.title || ''))) continue
            pushId(card.id)
            pushId(card.dissid)
            pushId(card.extra?.dissid)
            pushId(card.extra?.id)
            pushId(card.jump_info?.dissid)
          }
        }
      }
      return ids
    } catch (error) {
      txLog.warn(`daily_rec_playlist_not_found reason=unknown action=fallback_to_alternative`)
      return []
    }
  },

  async getDaily30Songs() {
    const cacheKey = dailyCacheKey(settingState.setting['common.tx_cookie'] || '')
    if (dailyCache.key === cacheKey && dailyCache.list.length) {
      return dailyCache.list
    }

    const playlistIds = await this.findDailyPlaylistCardId()
    if (!playlistIds.length) throw new Error('推荐流中没有找到「每日30首」歌单')

    /*
      Try every candidate id and keep the longest result. The shelf card id is
      not always the playlist id, and a wrong id resolves to a short unrelated
      list (which is how the home card ended up with only a few songs).
      The diss API itself returns the full `songlist` in one response.
    */
    let songs = []
    let usedId = ''
    for (const id of playlistIds.slice(0, 4)) {
      try {
        const detail = await songList.getListDetail(id, 1)
        const list = (detail?.list ?? []).slice(0, 30)
        console.log(`[TX][daily_rec] candidate_id=${id} count=${list.length}`)
        if (list.length > songs.length) {
          songs = list
          usedId = id
        }
        if (songs.length >= 30) break
      } catch (error) {
        txLog.warn(`daily_rec_candidate_failed id=${id} reason=${error?.message ?? error}`)
      }
    }
    if (!songs.length) throw new Error('「每日30首」歌单为空')

    console.log(`[TX][daily_rec] playlist_id=${usedId} count=${songs.length}`)
    dailyCache.key = cacheKey
    dailyCache.list = songs
    return songs
  },

  async composeDailyRecommend() {
    const collected = []
    const seenIds = new Set()
    let from = 0
    /*
      The radio endpoint may answer with fewer tracks than asked. Page a few
      times so the daily card does not end up with a tiny list.
    */
    for (let round = 0; round < 4 && collected.length < 30; round++) {
      const res = await this.getGuessRecommend(30, from, [])
      const list = res?.list ?? []
      if (!list.length) break
      let added = 0
      for (const song of list) {
        const songId = song?.meta?.songId ?? song?.id
        if (!songId || seenIds.has(String(songId))) continue
        seenIds.add(String(songId))
        collected.push(song)
        added++
      }
      from += list.length
      if (!added) break
    }
    if (!collected.length) throw new Error('猜你喜欢拉取为空')
    return { list: collected.slice(0, 30), source: 'tx' }
  },

  async getDailyRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    const cookie = settingState.setting['common.tx_cookie']
    if (!cookie) throw new Error('未设置QQ音乐Cookie')

    try {
      const list = await this.getDaily30Songs()
      return { list, source: 'tx' }
    } catch (error) {
      txLog.warn(`daily_rec_fallback reason=unknown action=fallback_to_alternative`)
    }

    if (!isMusickeyOnly(cookie)) {
      try {
        const pageResult = await httpFetch('https://c.y.qq.com/node/musicmac/v6/index.html', {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Cookie: cookie,
          },
          dataType: 'raw',
        }).promise

        const html = typeof pageResult.body === 'string' ? pageResult.body : String(pageResult.body)

        const itemRegex =
          /<div[^>]*class="[^"]*playlist__item[^"]*"[^>]*>[\s\S]*?<div[^>]*class="[^"]*playlist__name[^"]*"[^>]*>今日私享<\/div>[\s\S]*?<a[^>]*data-rid="(\d+)"[^>]*>/i
        const itemMatch = html.match(itemRegex)
        let playlistId = itemMatch ? itemMatch[1] : ''

        if (!playlistId) {
          const altRegex = /<a[^>]*data-rid="(\d+)"[^>]*>[\s\S]{0,200}今日私享[\s\S]{0,200}<\/a>/i
          const altMatch = html.match(altRegex)
          if (altMatch) playlistId = altMatch[1]
        }

        if (!playlistId) {
          throw new Error('未找到今日私享歌单')
        }

        const detail = await songList.getListDetail(playlistId, 1)
        const songs = detail?.list ?? []

        if (!songs.length) throw new Error('今日私享歌单为空')

        return { list: songs.slice(0, 30), source: 'tx' }
      } catch (error) {
        const msg = String(error?.message ?? '')
        if (msg.includes('登录状态已过期') || msg.includes('Cookie已过期')) {
          return Promise.reject(error)
        }
      }
    }

    return this.composeDailyRecommend()
  },

  async getRadarRecommend(page = 1, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = {
        Page: page,
        ReqType: 0,
        FavSongs: [],
        EntranceSongs: [],
      }

      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        ;({ body, statusCode } = await signedCgi(
          'music.recommend.TrackRelationServer',
          'GetRadarSong',
          param
        ))
      } else {
        const payload = {
          comm: buildComm(),
          req_0: {
            module: 'music.recommend.TrackRelationServer',
            method: 'GetRadarSong',
            param,
          },
        }
        const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
        ;({ body, statusCode } = await httpFetch(url, {
          headers: {
            Cookie: cookie || '',
          },
        }).promise)
      }

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }

      if (body.code === 1000 || body.req_0?.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      if (body.req_0?.code) {
        throw new Error(`API错误: req_0.code=${body.req_0.code}`)
      }

      const reqData = body.req_0?.data

      let songs = []
      if (reqData?.VecSongs?.length) {
        songs = reqData.VecSongs.map((item) => item?.Track).filter((track) => track?.mid)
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
      const message = String(error?.message ?? '')
      if (
        message.includes('登录状态已过期') ||
        message.includes('Cookie已过期') ||
        message.includes('为空')
      ) {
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

      if (body.code === 1000 || body.req_0?.code === 1000) {
        const cookie = settingState.setting['common.tx_cookie']
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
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
        songlists = data.v_playlist.map((item) => ({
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

      if (body.code === 1000 || body.req_0?.code === 1000) {
        const cookie = settingState.setting['common.tx_cookie']
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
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
          Cookie: cookie || '',
        },
      }).promise

      if (statusCode !== 200) {
        throw new Error(`HTTP错误: ${statusCode}`)
      }

      if (body.code === 1000 || body.req_0?.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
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

      if (!songlist.length && reqData?.vecSongNew?.length) {
        songlist = reqData.vecSongNew.flatMap((group) =>
          (group.songs || group.song || []).map((item) => item.track || item)
        )
      }

      if (!songlist.length && reqData?.song?.length) {
        songlist = reqData.song.flatMap((item) => item.song || [])
      }

      if (!songlist.length && reqData?.vecSong?.length) {
        songlist = reqData.vecSong.map((item) => item.track || item)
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
