import { weapi, linuxapi } from './utils/crypto'
import { httpFetch } from '../../request'
import { formatPlayTime, sizeFormate, dateFormat, formatPlayCount } from '../../index'
import musicDetailApi from './musicDetail'
import { eapiRequest } from './utils/index'
import { formatSingerName } from '../utils'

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
    if (tryNum > 2) return Promise.reject(new Error('try max num'))

    const { id, cookie } = await this.getListId(rawId)
    if (cookie) this.cookie = cookie

    // 双端点策略（2026-09-20 真机/沙箱实测修正旧结论）：
    // - 匿名 weapi 与 linux/forward 的 trackIds 都是全量返回（4409 首歌单实测两端点均 4409 条），
    //   旧注释「weapi 截断 2000 首只回 990」已证伪（提交 2869d29 引入的错误归因）。
    // - 之前「不填 CK 就报错」的真相：linux/forward 是网易 Linux 客户端端点，部分网络 IP
    //   （校园网/蜂窝 CGNAT 等共享出口）会触发 -462 人机验证 / 405 操作频繁；填 CK 只是
    //   让登录态绕过 IP 风控。weapi（网页端点）在同网络下实测不触发。
    // - 主用 weapi（对齐上游 lx-lxwalnut），失败回退 linux/forward，两全其美；
    //   重试前退避 1s，避免无间隔连发加重 IP 频控。
    // - Cookie 交给请求层统一注入（utils/request.js 对 music.163.com 注入 common.wy_cookie），
    //   仅「id###token」私有歌单场景显式带 token，避免大小写两个 Cookie 头并存。
    const headersBase = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
      origin: 'https://music.163.com',
      Referer: 'https://music.163.com',
    }
    if (cookie) headersBase.cookie = cookie

    let body = null
    // 终态错误（401 隐私歌单 / -462 IP 风控人机验证）：重试无意义，直接抛给页面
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
          csrf_token: '',
        }),
      })

      const r = await requestObj_listDetail.promise
      if (r.statusCode === 200 && r.body?.code === this.successCode && r.body?.playlist) {
        body = r.body
      } else if (r.body?.code === 401) {
        terminalError = new Error(r.body.message || '该歌单为隐私歌单或需要登录')
      } else if (r.body?.code === -462) {
        // -462 verifyType 40：网易对该网络 IP 要求人机验证，换端点/重试都无效
        terminalError = new Error('网易风控：当前网络被要求人机验证，填写网易云 Cookie 可绕过，或更换网络后重试')
      } else {
        console.log(`[wy 歌单详情] weapi 主端点失败（code=${r.body?.code} status=${r.statusCode}），改走 linux/forward 兜底`)
      }
    } catch (err) {
      console.log('[wy 歌单详情] weapi 主端点异常：', err.message)
    }
    if (terminalError) throw terminalError

    if (!body) {
      // 兜底：网易 Linux 客户端端点（对齐上游 lx-music-mobile 的传统实现）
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
          terminalError = new Error('网易风控：当前网络被要求人机验证，填写网易云 Cookie 可绕过，或更换网络后重试')
        } else {
          console.log(`[wy 歌单详情] linux/forward 兜底也失败（code=${r.body?.code} status=${r.statusCode}）`)
        }
      } catch (err) {
        console.log('[wy 歌单详情] linux/forward 兜底异常：', err.message)
      }
    }
    if (terminalError) throw terminalError

    if (!body) {
      // 退避后再重试：无间隔连发会加重网易 IP 频控（405 操作频繁）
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
          // 发布者头像：网易云 creator 对象自带 avatarUrl（歌单详情页发布者行渲染用）
          authorAvatar: body.playlist.creator.avatarUrl || '',
          userId: body.playlist.userId,
        },
      }
    }

    // ⚠️ 这里必须是 1000，与上游（lx-music-mobile）一致；且必须配合
    // core/songlist.ts 的 getListDetailLimit 使用「上游 break 版」实现。
    // 两者是配对的：SDK 一次拿 1000 首 → 内存切成 33 个 30 首的本地页槽。
    // 4639 首的歌单只需 5 次 HTTP（上游实测），而不是 155 次。
    // 若改成 30，则每页 1 次 HTTP = 155 次连续往返 ≈ 15~45 秒（这就是本仓「加载很久」的根因）。
    // ⚠️ 不要只改这里：limit 与 getListDetailLimit 的切页实现必须同时是「上游版」，混用会丢歌。
    const limit = 1000
    const rangeStart = (page - 1) * limit
    let list
    try {
      // ⚠️ 第三个参数 forceQualityDetail 必须是 false（= 不传），对齐上游。
      // 传 true 会强制 musicDetail.filterList 走 else 分支 →
      // getBatchMusicQualityInfo(idList) → 「每首歌一个 HTTP 请求」。
      // 1000 首的歌单 = 1000 个并发请求，全部失败并刷屏
      // 「获取歌曲 xxx 音质信息失败」——这就是「更新批量报错 + 时长巨长」的根因。
      // 不传时走 if 分支：直接从接口返回的 songs[].hMusic/mMusic/lMusic/sqMusic/hrMusic
      // 字段同步读音质，**零额外请求**。上游多年来一直是这么做的。
      list = (await musicDetailApi.getList(body.playlist.trackIds.slice(rangeStart, limit * page).map((trackId) => trackId.id))).list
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
        // 发布者头像：网易云 creator 对象自带 avatarUrl（歌单详情页发布者行渲染用）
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

// getList
// getTags
// getListDetail
