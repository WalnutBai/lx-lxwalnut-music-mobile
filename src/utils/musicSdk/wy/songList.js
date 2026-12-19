import { weapi, linuxapi } from './utils/crypto'
import { httpFetch } from '../../request'
import { formatPlayTime, sizeFormate, dateFormat, formatPlayCount } from '../../index'
import musicDetailApi from './musicDetail'
import { eapiRequest, readCookieField } from './utils/index'
import { formatSingerName } from '../utils'
import settingState from '@/store/setting/state'
import { sanitizeCookieWithLog } from '@/utils/cookie'

/**
 * Real code/status of the last failed playlist-detail attempt.
 *
 * Before 2026-11-05 a failed retry loop surfaced a bare `try max num`, so the UI showed
 * "load failed" while the account card still said "cookie valid" - both true, but nobody could
 * tell throttling from a genuinely missing playlist. The reason is now carried into the message.
 */
let lastDetailFailReason = ''

export default {
  _requestObj_tags: null,
  _requestObj_hotTags: null,
  _requestObj_list: null,
  limit_list: 30,
  limit_song: 100000,
  successCode: 200,
  cookie: 'MUSIC_U=',
  sortList: [
    {
      name: '最热',
      tid: 'hot',
      id: 'hot',
    },
  ],
  regExps: {
    listDetailLink: /^.+(?:\?|&)id=(\d+)(?:&.*$|#.*$|$)/,
    listDetailLink2: /^.+\/playlist\/(\d+)\/\d+\/.+$/,
  },

  async handleParseId(link, retryNum = 0) {
    if (retryNum > 2) throw new Error('link try max num')

    const requestObj_listDetailLink = httpFetch(link)
    const { url, statusCode } = await requestObj_listDetailLink.promise
    // console.log(headers)
    if (statusCode > 400) return this.handleParseId(link, ++retryNum)
    return this.regExps.listDetailLink.test(url)
      ? url.replace(this.regExps.listDetailLink, '$1')
      : url.replace(this.regExps.listDetailLink2, '$1')
  },

  async getListId(id) {
    let cookie
    if (/###/.test(id)) {
      const [url, token] = id.split('###')
      id = url
      cookie = `MUSIC_U=${token}`
    }
    if (/[?&:/]/.test(id)) {
      if (this.regExps.listDetailLink.test(id)) {
        id = id.replace(this.regExps.listDetailLink, '$1')
      } else if (this.regExps.listDetailLink2.test(id)) {
        id = id.replace(this.regExps.listDetailLink2, '$1')
      } else {
        id = await this.handleParseId(id)
      }
      // console.log(id)
    }
    return { id, cookie }
  },

  async getListDetail(rawId, page, tryNum = 0) {
    if (tryNum > 2) {
      // Stop throwing a bare `try max num`: carry the real code/status so the UI can tell
      // throttling apart from other causes.
      return Promise.reject(
        new Error(
          lastDetailFailReason
            ? `网易歌单详情获取失败（${lastDetailFailReason}），请稍后重试`
            : 'try max num'
        )
      )
    }

    const { id, cookie } = await this.getListId(rawId)
    if (cookie) this.cookie = cookie
    /*
      2026-11-05 fix for "playlist detail occasionally empty / response_not_json":
      this used to rely only on the cookie parsed by `getListId()` (usually empty), so the detail
      request went out anonymously (log `[WY][list] detail_start ... cookie=none`); once throttled
      the body came back empty, JSON parsing failed, the fallback retried, and `try max num` surfaced.
      The login cookie from settings is now used as a fallback (sanitized), matching song detail.
    */
    const effectiveCookie =
      cookie || sanitizeCookieWithLog(settingState.setting['common.wy_cookie'], 'wy/list')
    const csrfToken = readCookieField(effectiveCookie, '__csrf') || readCookieField(effectiveCookie, '_csrf')
    // Diagnostic: did this playlist open carry a login cookie? (Logcat filter `[WY][list]`)
    console.log(
      `[WY][list] detail_start id=${id} page=${page} cookie=${cookie ? `yes(len=${String(cookie).length})` : 'none'} try=${tryNum}`
    )

    const headersBase = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
      origin: 'https://music.163.com',
      Referer: 'https://music.163.com',
    }
    if (effectiveCookie) headersBase.cookie = effectiveCookie

    let body = null
    let terminalError = null
    try {
      const requestObj_listDetail = httpFetch('https://music.163.com/weapi/v3/playlist/detail', {
        method: 'post',
        headers: headersBase,
        credentials: 'omit',
        cache: 'default',
        form: weapi({
          id,
          n: this.limit_song,
          s: 8,
          csrf_token: csrfToken,
        }),
      })

      const r = await requestObj_listDetail.promise
      if (r.statusCode === 200 && r.body?.code === this.successCode && r.body?.playlist) {
        body = r.body
      } else if (r.body?.code === 401) {
        terminalError = new Error(r.body.message || '该歌单为隐私歌单或需要登录')
      } else if (r.body?.code === -462) {
        terminalError = new Error(
          '网易风控：当前网络被要求人机验证，填写网易云 Cookie 可绕过，或更换网络后重试'
        )
      } else if (r.body?.code === 460 || r.statusCode === 429) {
        /*
          460 means "too many requests". The cookie is not expired (the account endpoint still
          works) and the playlist does exist, so a bare `try max num` would be misleading.
        */
        terminalError = new Error('网易接口请求过于频繁（code=460），请稍后重试')
      } else {
        lastDetailFailReason = `weapi code=${r.body?.code ?? 'null'} status=${r.statusCode}`
        console.log(
          `[wy 歌单详情] weapi 主端点失败（code=${r.body?.code} status=${r.statusCode}），改走 linux/forward 兜底`
        )
      }
    } catch (err) {
      console.log('[WY][playlist_detail] weapi_primary_endpoint_error:', err.message)
    }
    if (terminalError) throw terminalError

    if (!body) {
      try {
        const requestObj_listDetailFallback = httpFetch('https://music.163.com/api/linux/forward', {
          method: 'post',
          headers: {
            ...headersBase,
            'User-Agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
          },
          credentials: 'omit',
          cache: 'default',
          form: linuxapi({
            method: 'POST',
            url: 'https://music.163.com/api/v3/playlist/detail',
            params: {
              id,
              n: this.limit_song,
              s: 8,
            },
          }),
        })

        const r = await requestObj_listDetailFallback.promise
        if (r.statusCode === 200 && r.body?.code === this.successCode && r.body?.playlist) {
          body = r.body
        } else if (r.body?.code === 401) {
          terminalError = new Error(r.body.message || '该歌单为隐私歌单或需要登录')
        } else if (r.body?.code === -462) {
          terminalError = new Error(
            '网易风控：当前网络被要求人机验证，填写网易云 Cookie 可绕过，或更换网络后重试'
          )
        } else {
          console.log(
            `[wy 歌单详情] linux/forward 兜底也失败（code=${r.body?.code} status=${r.statusCode}）`
          )
        }
      } catch (err) {
        console.log('[WY][playlist_detail] linux_forward_fallback_error:', err.message)
      }
    }
    if (terminalError) throw terminalError

    if (!body) {
      await new Promise((resolve) => setTimeout(resolve, 1000))
      return this.getListDetail(rawId, page, ++tryNum)
    }
    if (!body.playlist.trackIds || body.playlist.trackIds.length === 0) {
      return {
        list: [],
        page: 1,
        limit: this.limit_song,
        total: 0,
        source: 'wy',
        info: {
          play_count: formatPlayCount(body.playlist.playCount),
          name: body.playlist.name,
          img: body.playlist.coverImgUrl,
          desc: body.playlist.description,
          author: body.playlist.creator.nickname,
          authorAvatar: body.playlist.creator.avatarUrl || '',
          userId: body.playlist.userId,
        },
      }
    }

    /*
      2026-11-05 fix for "opening certain NetEase playlists always fails (try max num)":
      this used to hardcode `limit = 1000`, so the first page fetched 1000 song details at once
      (`musicDetail.getList` splits that into two concurrent 500-item `weapi/v3/song/detail`
      requests). NetEase rate-limits that endpoint, all three retries failed, `try max num` surfaced.
      1000 also contradicts the paging semantics (30-50 per page).
      Now 100: the first screen needs a single song/detail request, and `maxPage = ceil(total / 100)`
      matches load-more.
    */
    const limit = 100
    const rangeStart = (page - 1) * limit
    let list
    try {
      list = (
        await musicDetailApi.getList(
          body.playlist.trackIds.slice(rangeStart, limit * page).map((trackId) => trackId.id)
        )
      ).list
    } catch (err) {
      console.log(err instanceof Error ? err.message : err)
      if (err.message == 'try max num') throw err
      return this.getListDetail(rawId, page, ++tryNum)
    }

    return {
      list,
      page,
      limit,
      total: body.playlist.trackIds.length,
      source: 'wy',
      info: {
        play_count: formatPlayCount(body.playlist.playCount),
        name: body.playlist.name,
        img: body.playlist.coverImgUrl,
        desc: body.playlist.description,
        author: body.playlist.creator.nickname,
        authorAvatar: body.playlist.creator.avatarUrl || '',
        userId: body.playlist.userId,
      },
    }
  },
  filterListDetail({ playlist: { tracks }, privileges }) {
    // console.log(tracks, privileges)
    const list = []
    tracks.forEach((item, index) => {
      const types = []
      const _types = {}
      let size
      let privilege = privileges[index]
      if (privilege.id !== item.id) privilege = privileges.find((p) => p.id === item.id)
      if (!privilege) return

      if (privilege.maxBrLevel == 'hires') {
        size = item.hr ? sizeFormate(item.hr.size) : null
        types.push({ type: 'hires', size })
        _types.hires = {
          size,
        }
      }
      switch (privilege.maxbr) {
        case 999000:
          size = item.sq ? sizeFormate(item.sq.size) : null
          types.push({ type: 'flac', size })
          _types.flac = {
            size,
          }
        case 320000:
          size = item.h ? sizeFormate(item.h.size) : null
          types.push({ type: '320k', size })
          _types['320k'] = {
            size,
          }
        case 192000:
        case 128000:
          size = item.l ? sizeFormate(item.l.size) : null
          types.push({ type: '128k', size })
          _types['128k'] = {
            size,
          }
      }

      types.reverse()

      if (item.pc) {
        list.push({
          singer: item.pc.ar ?? '',
          artists: item.ar,
          name: item.pc.sn ?? '',
          alias: item.alia && item.alia.length ? item.alia[0] : '',
          albumName: item.pc.alb ?? '',
          albumId: item.al?.id,
          source: 'wy',
          interval: formatPlayTime(item.dt / 1000),
          songmid: item.id,
          img: item.al?.picUrl ?? '',
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
          meta: {
            songId: item.id,
            fee: item.fee,
            albumName: item.pc.alb ?? '',
            albumId: item.al?.id,
            picUrl: item.al?.picUrl,
            qualitys: types,
            _qualitys: _types,
            originCoverType: item.originCoverType,
            noCopyrightRcmd: item.noCopyrightRcmd,
            mv: item.mv,
          },
        })
      } else {
        list.push({
          singer: formatSingerName(item.ar, 'name'),
          artists: item.ar,
          name: item.name ?? '',
          alias: item.alia && item.alia.length ? item.alia[0] : '',
          albumName: item.al?.name,
          albumId: item.al?.id,
          source: 'wy',
          interval: formatPlayTime(item.dt / 1000),
          songmid: item.id,
          img: item.al?.picUrl,
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
          meta: {
            songId: item.id,
            fee: item.fee,
            albumName: item.al?.name,
            albumId: item.al?.id,
            picUrl: item.al?.picUrl,
            qualitys: types,
            _qualitys: _types,
            originCoverType: item.originCoverType,
            noCopyrightRcmd: item.noCopyrightRcmd,
            mv: item.mv,
          },
        })
      }
    })
    return list
  },

  getList(sortId, tagId, page, tryNum = 0) {
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    if (this._requestObj_list) this._requestObj_list.cancelHttp()
    this._requestObj_list = httpFetch('https://music.163.com/weapi/playlist/list', {
      method: 'post',
      form: weapi({
        cat: tagId || '全部',
        order: sortId,
        limit: this.limit_list,
        offset: this.limit_list * (page - 1),
        total: true,
      }),
    })
    return this._requestObj_list.promise.then(({ body }) => {
      // console.log(body)
      if (body.code !== this.successCode) return this.getList(sortId, tagId, page, ++tryNum)
      return {
        list: this.filterList(body.playlists),
        total: parseInt(body.total),
        page,
        limit: this.limit_list,
        source: 'wy',
      }
    })
  },
  filterList(rawData) {
    // console.log(rawData)
    return rawData.map((item) => ({
      play_count: formatPlayCount(item.playCount),
      id: String(item.id),
      author: item.creator.nickname,
      name: item.name,
      time: item.createTime ? dateFormat(item.createTime, 'Y-M-D') : '',
      img: item.coverImgUrl,
      grade: item.grade,
      total: item.trackCount,
      desc: item.description,
      source: 'wy',
      userId: item.userId,
    }))
  },

  getTag(tryNum = 0) {
    if (this._requestObj_tags) this._requestObj_tags.cancelHttp()
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    this._requestObj_tags = httpFetch('https://music.163.com/weapi/playlist/catalogue', {
      method: 'post',
      form: weapi({}),
    })
    return this._requestObj_tags.promise.then(({ body }) => {
      // console.log(JSON.stringify(body))
      if (body.code !== this.successCode) return this.getTag(++tryNum)
      return this.filterTagInfo(body)
    })
  },
  filterTagInfo({ sub, categories }) {
    const subList = {}
    for (const item of sub) {
      if (!subList[item.category]) subList[item.category] = []
      subList[item.category].push({
        parent_id: categories[item.category],
        parent_name: categories[item.category],
        id: item.name,
        name: item.name,
        source: 'wy',
      })
    }

    const list = []
    for (const key of Object.keys(categories)) {
      list.push({
        name: categories[key],
        list: subList[key],
        source: 'wy',
      })
    }
    return list
  },

  getHotTag(tryNum = 0) {
    if (this._requestObj_hotTags) this._requestObj_hotTags.cancelHttp()
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    this._requestObj_hotTags = httpFetch('https://music.163.com/weapi/playlist/hottags', {
      method: 'post',
      form: weapi({}),
    })
    return this._requestObj_hotTags.promise.then(({ body }) => {
      // console.log(JSON.stringify(body))
      if (body.code !== this.successCode) return this.getTag(++tryNum)
      return this.filterHotTagInfo(body.tags)
    })
  },
  filterHotTagInfo(rawList) {
    return rawList.map((item) => ({
      id: item.playlistTag.name,
      name: item.playlistTag.name,
      source: 'wy',
    }))
  },

  getTags() {
    return Promise.all([this.getTag(), this.getHotTag()]).then(([tags, hotTag]) => ({
      tags,
      hotTag,
      source: 'wy',
    }))
  },

  async getDetailPageUrl(rawId) {
    const { id } = await this.getListId(rawId)
    return `https://music.163.com/#/playlist?id=${id}`
  },

  search(text, page, limit = 20) {
    return eapiRequest('/api/cloudsearch/pc', {
      s: text,
      type: 1000,
      limit,
      total: page == 1,
      offset: limit * (page - 1),
    }).promise.then(({ body }) => {
      if (body.code != this.successCode) throw new Error('filed')
      // console.log(body)
      return {
        list: this.filterList(body.result.playlists),
        limit,
        total: body.result.playlistCount,
        source: 'wy',
      }
    })
  },
}
