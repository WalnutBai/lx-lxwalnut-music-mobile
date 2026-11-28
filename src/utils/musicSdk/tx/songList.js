import txUser from './user'
import { parseQQCookieCredential } from './login'
import { httpFetch } from '../../request'
import { decodeName, formatPlayTime, dateFormat, formatPlayCount } from '../../index'
import { formatSingerName, pickAuthorAvatar } from '../utils'
import { getBatchMusicQualityInfo } from './quality_detail'

import settingState from '@/store/setting/state'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'
import { stringMd5 } from 'react-native-quick-md5'
import { log } from '@/utils/log'

const fetchDissPage = async ({ id, begin, num, signed, cookie }) => {
  const param = {
    disstid: parseInt(id),
    dirid: 0,
    tag: begin === 0,
    song_begin: begin,
    song_num: num,
    userinfo: begin === 0,
    orderlist: begin === 0,
    onlysonglist: begin !== 0,
  }
  if (signed) {
    const body = await txUser.sendSignedRequest({
      comm: { ct: 24, cv: 1800 },
      req_0: { module: 'music.srfDissInfo.DissInfo', method: 'CgiGetDiss', param },
    })
    return body?.req_0?.data
  }
  const payload = {
    comm: { ct: 24, cv: 1800 },
    req_0: { module: 'music.srfDissInfo.DissInfo', method: 'CgiGetDiss', param },
  }
  const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
  const { body } = await httpFetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Referer: 'https://y.qq.com/',
      Cookie: cookie || '',
    },
  }).promise
  return body?.req_0?.data
}

/**
 * The diss API sometimes answers with fewer songs than `total_song_num`.
 * Page through `song_begin` until everything is collected.
 */
const collectAllDissSongs = async (firstData, { id, signed, cookie }) => {
  const data = firstData
  let songs = data?.songlist || []
  let total = data?.total_song_num ?? data?.songnum ?? songs.length
  let guard = 0
  while (songs.length < total && guard++ < 10) {
    const more = await fetchDissPage({
      id,
      begin: songs.length,
      num: 100,
      signed,
      cookie,
    }).catch(() => null)
    const moreSongs = more?.songlist || []
    if (!moreSongs.length) break
    songs = songs.concat(moreSongs)
    total = more?.total_song_num ?? more?.songnum ?? total
  }
  if (songs.length !== (data?.songlist || []).length) {
    console.log('[TX][diss_paging]', {
      id: String(id),
      firstPage: (data?.songlist || []).length,
      total,
      collected: songs.length,
    })
  }
  return { data, songs }
}

export default {
  _requestObj_tags: null,
  _requestObj_hotTags: null,
  _requestObj_list: null,
  limit_list: 36,
  limit_song: 100000,
  successCode: 0,
  sortList: [
    {
      name: '最热',
      id: 5,
    },
    {
      name: '最新',
      id: 2,
    },
  ],
  regExps: {
    hotTagHtml: /class="c_bg_link js_tag_item" data-id="\w+">.+?<\/a>/g,
    hotTag: /data-id="(\w+)">(.+?)<\/a>/,
    listDetailLink: /\/playlist\/(\d+)/,
    listDetailLink2: /(?:^|[?&])id=(\d+)/,
  },
  tagsUrl:
    'https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=%7B%22tags%22%3A%7B%22method%22%3A%22get_all_categories%22%2C%22param%22%3A%7B%22qq%22%3A%22%22%7D%2C%22module%22%3A%22playlist.PlaylistAllCategoriesServer%22%7D%7D',
  hotTagUrl: 'https://c.y.qq.com/node/pc/wk_v15/category_playlist.html',
  getListUrl(sortId, id, page) {
    if (id) {
      id = parseInt(id)
      return `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(
        JSON.stringify({
          comm: { cv: 1602, ct: 20 },
          playlist: {
            method: 'get_category_content',
            param: {
              titleid: id,
              caller: '0',
              category_id: id,
              size: this.limit_list,
              page: page - 1,
              use_page: 1,
            },
            module: 'playlist.PlayListCategoryServer',
          },
        })
      )}`
    }
    return `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(
      JSON.stringify({
        comm: { cv: 1602, ct: 20 },
        playlist: {
          method: 'get_playlist_by_tag',
          param: {
            id: 10000000,
            sin: this.limit_list * (page - 1),
            size: this.limit_list,
            order: sortId,
            cur_page: page,
          },
          module: 'playlist.PlayListPlazaServer',
        },
      })
    )}`
  },
  getListDetailUrl(id) {
    return `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${id}&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`
  },

  getTag(tryNum = 0) {
    if (this._requestObj_tags) this._requestObj_tags.cancelHttp()
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    this._requestObj_tags = httpFetch(this.tagsUrl)
    return this._requestObj_tags.promise.then(({ body }) => {
      if (body.code !== this.successCode) return this.getTag(++tryNum)
      return this.filterTagInfo(body.tags.data.v_group)
    })
  },
  getHotTag(tryNum = 0) {
    if (this._requestObj_hotTags) this._requestObj_hotTags.cancelHttp()
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    this._requestObj_hotTags = httpFetch(this.hotTagUrl)
    return this._requestObj_hotTags.promise.then(({ statusCode, body }) => {
      if (statusCode !== 200) return this.getHotTag(++tryNum)
      return this.filterInfoHotTag(body)
    })
  },
  filterInfoHotTag(html) {
    let hotTag = html.match(this.regExps.hotTagHtml)
    const hotTags = []
    if (!hotTag) return hotTags

    hotTag.forEach((tagHtml) => {
      let result = tagHtml.match(this.regExps.hotTag)
      if (!result) return
      hotTags.push({
        id: parseInt(result[1]),
        name: result[2],
        source: 'tx',
      })
    })
    return hotTags
  },
  filterTagInfo(rawList) {
    return rawList.map((type) => ({
      name: type.group_name,
      list: type.v_item.map((item) => ({
        parent_id: type.group_id,
        parent_name: type.group_name,
        id: item.id,
        name: item.name,
        source: 'tx',
      })),
    }))
  },

  getList(sortId, tagId, page, tryNum = 0) {
    if (tryNum > 2) return Promise.reject(new Error('try max num'))
    // Each caller owns its request; cancelling the previous one aborted the
    // home feed's plaza request whenever the songlist page loaded at the same time.
    const requestObj = httpFetch(this.getListUrl(sortId, tagId, page))
    this._requestObj_list = requestObj
    return requestObj.promise.then(({ body }) => {
      if (body.code !== this.successCode) {
        return this.getList(sortId, tagId, page, ++tryNum)
      }
      return tagId
        ? this.filterList2(body.playlist.data, page)
        : this.filterList(body.playlist.data, page)
    })
  },

  filterList(data, page) {
    return {
      list: data.v_playlist.map((item) => ({
        play_count: formatPlayCount(item.access_num),
        id: String(item.tid),
        author: item.creator_info.nick,
        name: item.title,
        time: item.modify_time ? dateFormat(item.modify_time * 1000, 'Y-M-D') : '',
        img: item.cover_url_medium,
        total: item.song_ids?.length,
        desc: decodeName(item.desc).replace(/<br>/g, '\n'),
        source: 'tx',
      })),
      total: data.total,
      page,
      limit: this.limit_list,
      source: 'tx',
    }
  },
  filterList2({ content }, page) {
    return {
      list: content.v_item.map(({ basic }) => ({
        play_count: formatPlayCount(basic.play_cnt),
        id: String(basic.tid),
        author: basic.creator.nick,
        name: basic.title,
        img: basic.cover.medium_url || basic.cover.default_url,
        desc: decodeName(basic.desc).replace(/<br>/g, '\n'),
        source: 'tx',
      })),
      total: content.total_cnt,
      page,
      limit: this.limit_list,
      source: 'tx',
    }
  },

  async handleParseId(link, retryNum = 0) {
    if (retryNum > 2) return Promise.reject(new Error('link try max num'))

    const requestObj_listDetailLink = httpFetch(link)
    const {
      headers: { location },
      statusCode,
    } = await requestObj_listDetailLink.promise
    if (statusCode > 400) return this.handleParseId(link, ++retryNum)
    return location == null ? link : location
  },

  async getListId(id) {
    if (/[?&:/]/.test(id)) {
      if (!this.regExps.listDetailLink.test(id)) {
        id = await this.handleParseId(id)
      }
      let result = this.regExps.listDetailLink.exec(id)
      if (!result) {
        result = this.regExps.listDetailLink2.exec(id)
        if (!result) throw new Error('failed')
      }
      id = result[1]
    }
    return id
  },
  async getListDetailNew(id, tryNum = 0) {
    const cookie = settingState.setting['common.tx_cookie']
    const credential = parseQQCookieCredential(cookie)
    const hasSkey = /(?:^|;)\s*(?:skey|p_skey)=/.test(cookie)
    console.log('[DEBUG-QQ-PLAYLIST] request-start', {
      id: String(id),
      retry: tryNum,
      hasCookie: Boolean(cookie),
      authType: credential && !hasSkey ? 'musickey' : 'skey',
    })
    if (tryNum > 2) return this.getListDetail2(id)

    id = await this.getListId(id)
    if (credential && !hasSkey) {
      const body = await txUser.sendSignedRequest({
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.srfDissInfo.DissInfo',
          method: 'CgiGetDiss',
          param: {
            disstid: parseInt(id),
            dirid: 0,
            tag: true,
            song_begin: 0,
            song_num: 999999,
            userinfo: true,
            orderlist: true,
            onlysonglist: false,
          },
        },
      })
      const collected = await collectAllDissSongs(body?.req_0?.data, {
        id,
        signed: true,
        cookie,
      })
      const data = collected.data
      const songs = collected.songs
      console.log('[DEBUG-QQ-PLAYLIST] musickey-response', {
        id: String(id),
        outerCode: body?.code,
        reqCode: body?.req_0?.code,
        rawSongCount: songs.length,
        totalSongNum: data?.total_song_num ?? data?.songnum ?? null,
      })
      if (body?.code !== 0 || body?.req_0?.code !== 0 || !songs.length) {
        throw new Error('QQ手机号歌单接口未返回歌曲')
      }
      const dirInfo = data.dirinfo || data.dissinfo || {}
      const list = await this.filterListDetailNew(songs)
      return {
        list,
        page: 1,
        limit: songs.length + 1,
        total: data.total_song_num ?? data.songnum ?? songs.length,
        source: 'tx',
        info: {
          name: dirInfo.title || dirInfo.dissname || '',
          img: dirInfo.picurl || dirInfo.logo || '',
          desc: decodeName(dirInfo.desc ?? '').replace(/<br>/g, '\n'),
          author: dirInfo.creator?.nick || dirInfo.host_nick || '',
          authorAvatar: pickAuthorAvatar('tx', dirInfo, [
            'creator.headurl',
            'creator.head_pic',
            'creator.headpic',
            'creator.avatar',
            'creator_info.headurl',
            'creator_info.head_pic',
          ]),
          play_count: formatPlayCount(dirInfo.listennum || 0),
        },
      }
    }

    const payload = {
      comm: { ct: 24, cv: 1800 },
      req_0: {
        module: 'music.srfDissInfo.DissInfo',
        method: 'CgiGetDiss',
        param: {
          disstid: parseInt(id),
          dirid: 0,
          tag: true,
          song_begin: 0,
          song_num: 999999,
          userinfo: true,
          orderlist: true,
          onlysonglist: false,
        },
        module: 'music.srfDissInfo.DissInfo',
      },
    }

    const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`
    const { body } = await httpFetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Referer: 'https://y.qq.com/',
        Cookie: cookie || '',
      },
    }).promise

    const collected = await collectAllDissSongs(body?.req_0?.data, {
      id,
      signed: false,
      cookie,
    })
    const data = collected.data
    const songs = collected.songs
    console.log('[DEBUG-QQ-PLAYLIST] response', {
      id: String(id),
      outerCode: body?.code,
      reqCode: body?.req_0?.code,
      retCode: data?.retCode,
      rawSongCount: songs.length,
      totalSongNum: data?.total_song_num ?? data?.songnum ?? null,
      hasDirInfo: Boolean(data?.dirinfo || data?.dissinfo),
    })
    if (body?.code === 1000) {
      throw new Error('QQ音乐Cookie已过期，请重新获取')
    }
    if (
      !body?.req_0 ||
      (data?.retCode !== undefined && data.retCode !== 0) ||
      !data?.songlist ||
      songs.length === 0
    ) {
      console.log('[DEBUG-QQ-PLAYLIST] fallback-legacy', {
        id: String(id),
        reason: songs.length === 0 ? 'empty-songlist' : 'invalid-response',
        totalSongNum: data?.total_song_num ?? data?.songnum ?? null,
      })
      try {
        return await this.getListDetail2(id)
      } catch (error) {
        error.qqLegacyAttempted = true
        throw error
      }
    }

    const dirInfo = data.dirinfo || data.dissinfo || {}
    const list = await this.filterListDetailNew(songs)
    console.log('[DEBUG-QQ-PLAYLIST] filtered', {
      id: String(id),
      rawSongCount: songs.length,
      filteredSongCount: list.length,
      droppedCount: songs.length - list.length,
    })
    return {
      list,
      page: 1,
      limit: songs.length + 1,
      total: data.total_song_num ?? data.songnum ?? songs.length,
      source: 'tx',
      info: {
        name: dirInfo.title || dirInfo.dissname || '',
        img: dirInfo.picurl || dirInfo.logo || '',
        desc: decodeName(dirInfo.desc ?? '').replace(/<br>/g, '\n'),
        author: dirInfo.creator?.nick || dirInfo.host_nick || '',
        authorAvatar: pickAuthorAvatar('tx', dirInfo, [
          'creator.headurl',
          'creator.head_pic',
          'creator.headpic',
          'creator.avatar',
          'creator_info.headurl',
          'creator_info.head_pic',
        ]),
        play_count: formatPlayCount(dirInfo.listennum || 0),
      },
    }
  },
  async getListDetail2(id, tryNum = 0) {
    if (tryNum > 2) return Promise.reject(new Error('获取QQ歌单详情失败'))
    const cookie = settingState.setting['common.tx_cookie']
    console.log('[DEBUG-QQ-PLAYLIST] legacy-request', {
      id: String(id),
      retry: tryNum,
      hasCookie: Boolean(cookie),
    })
    const requestObj = httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'post',
      headers: {
        Origin: 'https://y.qq.com',
        Referer: `https://y.qq.com/n/yqq/playsquare/${id}.html`,
        Cookie: cookie || '',
      },
      body: {
        comm: {
          cv: 4747474,
          ct: 24,
          format: 'json',
          inCharset: 'utf-8',
          outCharset: 'utf-8',
          platform: 'yqq.json',
          needNewCode: 1,
          uin: 0,
        },
        req_1: {
          module: 'music.srfDissInfo.aiDissInfo',
          method: 'uniform_get_Dissinfo',
          param: {
            disstid: parseInt(id),
            userinfo: 1,
            tag: 1,
            orderlist: 1,
            song_begin: 0,
            song_num: this.limit_song,
            onlysonglist: 0,
            enc_host_uin: '',
          },
        },
      },
    })
    const { body } = await requestObj.promise
    const result = body?.req_1?.data
    const songs = result?.songlist ?? []
    console.log('[DEBUG-QQ-PLAYLIST] legacy-response', {
      id: String(id),
      outerCode: body?.code,
      reqCode: body?.req_1?.code,
      rawSongCount: songs.length,
      totalSongNum: result?.total_song_num ?? result?.songnum ?? null,
    })
    if (body?.code !== this.successCode) return this.getListDetail2(id, tryNum + 1)
    if (body.req_1?.code !== this.successCode || !songs.length) {
      throw new Error('获取QQ歌单详情失败')
    }
    const dirInfo = result.dirinfo || result.dissinfo || {}
    return {
      list: await this.filterListDetail(songs),
      page: 1,
      limit: this.limit_song,
      total: result.total_song_num ?? result.songnum ?? songs.length,
      source: 'tx',
      info: {
        name: dirInfo.title || dirInfo.dissname || '',
        img: dirInfo.picurl || dirInfo.logo || '',
        desc: decodeName(dirInfo.desc ?? '').replace(/<br>/g, '\n'),
        author: dirInfo.host_nick || dirInfo.creator?.nick || '',
        authorAvatar: pickAuthorAvatar('tx', dirInfo, [
          'creator.headurl',
          'creator.head_pic',
          'creator.headpic',
          'creator.avatar',
          'creator_info.headurl',
          'creator_info.head_pic',
        ]),
        play_count: formatPlayCount(dirInfo.listennum || 0),
      },
    }
  },
  async filterListDetailNew(rawList) {
    const qualityInfoRequest = getBatchMusicQualityInfo(rawList)
    let qualityInfoMap = {}

    try {
      qualityInfoMap = await qualityInfoRequest.promise
    } catch (error) {
      log.warn(
        `SEARCH quality_info_failed total=${rawList.length} reason=${error?.message ?? 'unknown'} action=skip_quality_fields`
      )
    }

    const result = rawList
      .filter((item) => item.mid)
      .map((item) => {
        const { types = [], _types = {} } = qualityInfoMap[item.id] || {}

        return {
          singer: formatSingerName(item.singer, 'name'),
          name: item.title || item.name,
          albumName: item.album.name,
          albumId: item.album.mid,
          source: 'tx',
          interval: formatPlayTime(item.interval),
          songId: item.id,
          albumMid: item.album.mid,
          strMediaMid: item.file?.media_mid || '',
          songmid: item.mid,
          img:
            item.album.name === '' || item.album.name === '空'
              ? item.singer?.length
                ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg`
                : ''
              : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${item.album.mid}.jpg`,
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
          vid: item.mv?.vid || '',
        }
      })
    return result
  },

  async getListDetail(id, tryNum = 0) {
    if (tryNum > 2) {
      return Promise.reject(new Error('获取QQ歌单详情失败'))
    }

    id = await this.getListId(id)

    if (id === '99') {
      try {
        const cookie = settingState.setting['common.tx_cookie']
        const payload = {
          comm: { cv: 1602, ct: 20 },
          req_0: {
            module: 'music.radioProxy.MbTrackRadioSvr',
            method: 'get_radio_track',
            param: { id: 99, num: 30, from: 0, scene: 0, song_ids: [] },
          },
        }
        const url = `https://u.y.qq.com/cgi-bin/musicu.fcg?loginUin=0&hostUin=0&format=json&inCharset=utf-8&outCharset=utf-8&notice=0&platform=wk_v15.json&needNewCode=0&data=${encodeURIComponent(JSON.stringify(payload))}`

        const { body } = await httpFetch(url, {
          headers: {
            Cookie: cookie || '',
          },
        }).promise

        if (body?.code === 1000 || body?.req_0?.code === 1000) {
          if (cookie)
            markCookieExpired(
              'tx',
              stringMd5(cookie),
              'QQ音乐 Cookie 已过期或未设置，请前往设置更新'
            )
          throw new Error('QQ音乐Cookie已过期，请重新获取')
        }

        const tracks = body?.req_0?.data?.tracks || []
        if (tracks.length === 0) {
          if (cookie)
            markCookieExpired(
              'tx',
              stringMd5(cookie),
              'QQ音乐 Cookie 已过期或未设置，请前往设置更新'
            )
          throw new Error('QQ音乐Cookie已过期，请重新获取')
        }

        const list = await this.filterListDetailNew(tracks)
        return {
          list,
          page: 1,
          limit: list.length + 1,
          total: list.length,
          source: 'tx',
          info: {
            name: '猜你喜欢',
            img: 'https://y.gtimg.cn/mediastyle/y/img/cover_qzone_130.jpg',
            desc: '根据你的喜好推荐的歌曲',
            author: '',
            play_count: '',
          },
        }
      } catch (error) {
        if (
          error.message &&
          (error.message.includes('Cookie已过期') || error.message.includes('登录状态已过期'))
        ) {
          throw error
        }
        throw error
      }
    }

    try {
      const result = await this.getListDetailNew(id)
      return result
    } catch (error) {
      if (
        error.message &&
        (error.message.includes('Cookie已过期') ||
          error.message.includes('登录状态已过期') ||
          error.qqLegacyAttempted)
      ) {
        throw error
      }
      return this.getListDetail(id, tryNum + 1)
    }
  },
  async filterListDetail(rawList) {
    const qualityInfoRequest = getBatchMusicQualityInfo(rawList)
    let qualityInfoMap = {}

    try {
      qualityInfoMap = await qualityInfoRequest.promise
    } catch (error) {
      log.warn(
        `SEARCH quality_info_failed total=${rawList.length} reason=${error?.message ?? 'unknown'} action=skip_quality_fields`
      )
    }

    const result = rawList
      .filter((item) => item.mid)
      .map((item) => {
        const { types = [], _types = {} } = qualityInfoMap[item.id] || {}

        return {
          singer: formatSingerName(item.singer, 'name'),
          name: item.title,
          albumName: item.album.name,
          albumId: item.album.mid,
          source: 'tx',
          interval: formatPlayTime(item.interval),
          songId: item.id,
          albumMid: item.album.mid,
          strMediaMid: item.file.media_mid,
          songmid: item.mid,
          img:
            item.album.name === '' || item.album.name === '空'
              ? item.singer?.length
                ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg`
                : ''
              : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${item.album.mid}.jpg`,
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
          vid: item.mv?.vid || '',
        }
      })
    return result
  },
  getTags() {
    return Promise.all([this.getTag(), this.getHotTag()]).then(([tags, hotTag]) => ({
      tags,
      hotTag,
      source: 'tx',
    }))
  },

  async getDetailPageUrl(id) {
    id = await this.getListId(id)

    return `https://y.qq.com/n/ryqq/playlist/${id}`
  },

  search(text, page, limit = 20, retryNum = 0) {
    if (retryNum > 5) throw new Error('max retry')
    return httpFetch(
      `http://c.y.qq.com/soso/fcgi-bin/client_music_search_songlist?page_no=${
        page - 1
      }&num_per_page=${limit}&format=json&query=${encodeURIComponent(
        text
      )}&remoteplace=txt.yqq.playlist&inCharset=utf8&outCharset=utf-8`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; WOW64; Trident/5.0)',
          Referer: 'http://y.qq.com/portal/search.html',
        },
      }
    ).promise.then(({ body }) => {
      if (body.code != 0) return this.search(text, page, limit, ++retryNum)
      return {
        list: body.data.list.map((item) => {
          return {
            play_count: formatPlayCount(item.listennum),
            id: String(item.dissid),
            author: decodeName(item.creator.name),
            name: decodeName(item.dissname),
            time: dateFormat(item.createtime, 'Y-M-D'),
            img: item.imgurl,
            total: item.song_count,
            desc: decodeName(decodeName(item.introduction)).replace(/<br>/g, '\n'),
            source: 'tx',
          }
        }),
        limit,
        total: body.data.sum,
        source: 'tx',
      }
    })
  },
}
