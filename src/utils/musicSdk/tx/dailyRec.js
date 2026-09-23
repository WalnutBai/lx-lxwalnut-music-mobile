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

// 判断当前 Cookie 是否为 musickey 体系（手机号登录），且没有 skey（即无法走网页版 wk_v15 请求）。
const isMusickeyOnly = (cookie) => {
  const credential = parseQQCookieCredential(cookie)
  if (!credential) return false
  const hasSkey = /(?:^|;)\s*(skey|p_skey)=/.test(cookie || '')
  return !hasSkey
}

// 设备/qimei 上下文复用 login.ts 的共享缓存（getQQAuthContext），不再各自维护一份。

/**
 * QQ 的「每日推荐」本质是一个**系统自动歌单**，标题就叫「每日30首」
 * （不同版本里也可能写成「每日 30 首」）。它一天才更新一次、固定 30 首，
 * 并不是「每次刷新给一批新歌」的流式接口。
 *
 * ⚠️ 之前 musickey 体系拿不到它时，用「猜你喜欢」电台连续随机凑 30 首顶替，
 * 结果就是刷新一次换一批、可以无限刷 —— 那不是每日推荐。现在改回用真正的每日歌单。
 */
const DAILY_PLAYLIST_TITLE_RE = /每日\s*30\s*首/

/** 每日推荐一天一换，按「本地日期」缓存：同一天内刷新应该还是同一批 */
const dailyCache = { date: '', list: [] }
const getTodayKey = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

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
  const sign = await zzcSign(JSON.stringify(payload))
  // ⚠️ 身份必须双通道携带：comm 注入 qq/authst + Cookie 头带当前票据。
  // 部分接口（如 CgiGetTrackInfo）只认 Cookie 通道，缺了返回 10006（2026-09-11 真机实锤）。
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
  // 只在失败时输出，且把「请求 + 响应」一次打全 —— 用户可从软件内「日志」页直接复制反馈。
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

  /**
   * musickey 体系「主页推荐」：App 首页推荐流的真实内容是个性化推荐歌曲
   * （type 200 歌曲卡），并非歌单——歌单位置只有功能入口（每日30首/百万收藏/歌手漫游）。
   * 流程：get_recommend_feed 收集歌曲卡 id → CgiGetTrackInfo 批量拉完整曲目信息
   * （mid/歌手/专辑/音质，musickey 实测可用）→ transformSongList 合成可播放歌曲列表。
   */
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
      if (body.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }
      if (body.code !== 0) throw new Error(`API错误: code=${body.code}`)

      const songIds = []
      ;(body.req_0?.data?.v_shelf || []).forEach((shelf) => {
        ;(shelf.v_niche || []).forEach((niche) => {
          ;(niche.v_card || []).forEach((card) => {
            if (card.type === 200 && card.id) songIds.push(card.id)
          })
        })
      })
      if (!songIds.length) throw new Error('主页推荐流中没有歌曲卡')

      // 批量拉完整曲目信息（每批 30 个）
      // ⚠️ CgiGetTrackInfo 是匿名接口：绝不带 qq/authst/tmeLoginType 身份，也不带 Cookie——
      // 带了反而可能因身份失效被 10006 拒绝（PC 实测匿名可用且返回完整 mid/音质信息）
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

      if (body.code === 1000) {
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

  async getGuessRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    try {
      const cookie = settingState.setting['common.tx_cookie']
      // ⚠️ num 一次要满 30 首：猜你喜欢电台单次上限就是靠这个参数控制的，
      // 早期写成 5，导致「猜你喜欢」卡片只显示 5 首、每日推荐兜底要连打 10 次才凑够 30 首。
      const param = {
        id: 99,
        num: 30,
        from: 0,
        scene: 0,
        song_ids: [],
      }

      let body
      let statusCode
      if (isMusickeyOnly(cookie)) {
        // musickey 体系（手机号登录）：网页版 wk_v15 依赖 skey，拿不到个性化推荐，
        // 改走 App 版 POST + 签名 + comm 注入 qq/authst/tmeLoginType。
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

      if (body.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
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

  /**
   * 从主页推荐流里找 QQ「每日30首」系统歌单的 id。
   * 扫 get_recommend_feed 的所有卡片，命中第一个「标题匹配 + 有 id」的即返回；找不到返回空串。
   * 失败只记日志不抛错 —— 它只是每日推荐的第一选择，拿不到还有兜底路径。
   */
  async findDailyPlaylistCardId() {
    try {
      const cookie = settingState.setting['common.tx_cookie']
      const param = { direction: 0, page: 1, s_num: 0, v_cache: [] }

      let body
      if (isMusickeyOnly(cookie)) {
        ;({ body } = await signedCgi(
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

      const shelves = body.req_0?.data?.v_shelf || []
      for (const shelf of shelves) {
        for (const niche of shelf.v_niche || []) {
          for (const card of niche.v_card || []) {
            if (!card?.id) continue
            if (DAILY_PLAYLIST_TITLE_RE.test(String(card.title || ''))) return String(card.id)
          }
        }
      }
      return ''
    } catch (error) {
      txLog.warn(`daily_rec_playlist_not_found reason=unknown action=fallback_to_alternative`)
      return ''
    }
  },

  /**
   * 真正的 QQ「每日推荐」：取「每日30首」系统歌单的前 30 首。
   * 结果按本地日期缓存 —— 这个歌单本身一天才换一次，所以同一天内刷新必须还是同一批。
   */
  async getDaily30Songs() {
    const today = getTodayKey()
    if (dailyCache.date === today && dailyCache.list.length) {
      return dailyCache.list
    }

    const playlistId = await this.findDailyPlaylistCardId()
    if (!playlistId) throw new Error('推荐流中没有找到「每日30首」歌单')

    const detail = await songList.getListDetail(playlistId, 1)
    const songs = (detail?.list ?? []).slice(0, 30)
    if (!songs.length) throw new Error('「每日30首」歌单为空')

    dailyCache.date = today
    dailyCache.list = songs
    return songs
  },

  /**
   * 兜底用的合成版「每日推荐」：只有在拿不到「每日30首」歌单时才用。
   * 「猜你喜欢」电台每次返回都是新的随机歌，所以它**不能**代表每日推荐
   * （刷新一次换一批、可以无限刷），仅作最后退路。
   * num 已提到 30，正常一次就够；循环只是给"返回了重复歌曲"补位用的，
   * 万一服务端不认 num=30 仍按 5 首返回，这里会自动退回多轮拉取，不会变差。
   */
  async composeDailyRecommend() {
    const collected = []
    const seenIds = new Set()
    for (let pull = 0; pull < 4 && collected.length < 30; pull++) {
      const res = await this.getGuessRecommend()
      for (const song of res?.list ?? []) {
        const songId = song?.meta?.songId
        if (!songId || seenIds.has(songId)) continue
        seenIds.add(songId)
        collected.push(song)
      }
    }
    if (!collected.length) throw new Error('猜你喜欢拉取为空')
    return { list: collected.slice(0, 30), source: 'tx' }
  },

  async getDailyRecommend(retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))

    const cookie = settingState.setting['common.tx_cookie']
    if (!cookie) throw new Error('未设置QQ音乐Cookie')

    // ① 首选：真正的「每日30首」系统歌单（一天一换、固定 30 首）。
    //    命中就直接返回，同一天内走缓存，刷新不会再换一批。
    try {
      const list = await this.getDaily30Songs()
      return { list, source: 'tx' }
    } catch (error) {
      txLog.warn(`daily_rec_fallback reason=unknown action=fallback_to_alternative`)
    }

    // ② 有 skey 时抓 Mac 首页的「今日私享」歌单（也是真正的每日推荐，依赖 skey 网页）。
    //    musickey 体系（手机号登录）没有 skey，抓不到，直接跳到 ③。
    if (!isMusickeyOnly(cookie)) {
      try {
        // 1. 抓取 QQ Music Mac 首页，提取「今日私享」歌单 ID
        const pageResult = await httpFetch('https://c.y.qq.com/node/musicmac/v6/index.html', {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Cookie: cookie,
          },
          dataType: 'raw',
        }).promise

        const html = typeof pageResult.body === 'string' ? pageResult.body : String(pageResult.body)

        // 解析：找包含"今日私享"的 playlist__item，提取 data-rid
        const itemRegex =
          /<div[^>]*class="[^"]*playlist__item[^"]*"[^>]*>[\s\S]*?<div[^>]*class="[^"]*playlist__name[^"]*"[^>]*>今日私享<\/div>[\s\S]*?<a[^>]*data-rid="(\d+)"[^>]*>/i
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

        return { list: songs.slice(0, 30), source: 'tx' }
      } catch (error) {
        const msg = String(error?.message ?? '')
        if (msg.includes('登录状态已过期') || msg.includes('Cookie已过期')) {
          return Promise.reject(error)
        }
      }
    }

    // ③ 最后兜底：仍然用「猜你喜欢」电台合成（老逻辑）。
    //    它每次返回的是新的随机歌，只能保证"有 30 首"，不保证"每天是同一批"。
    return this.composeDailyRecommend()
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
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      if (body.code !== 0) {
        throw new Error(`API错误: code=${body.code}`)
      }

      const reqData = body.req_0?.data

      let songs = []
      if (reqData?.VecSongs?.length) {
        songs = reqData.VecSongs.map((item) => item.Track)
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

      if (body.code === 1000) {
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

      if (body.code === 1000) {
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
