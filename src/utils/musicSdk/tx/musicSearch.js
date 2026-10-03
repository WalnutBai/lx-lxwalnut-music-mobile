import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'
import { signRequest } from './utils'
import { txLog } from '@/utils/txLog'
import { getComm } from './utils/common'
import { httpFetch } from '../../request'

const stripHtml = (str) => (str || '').replace(/<\/?em>/g, '')

const SEARCH_TYPE_MAP = {
  0: '歌曲',
  1: '歌手',
  2: '专辑',
  3: '歌单',
  4: 'MV',
  7: '歌词',
  8: '用户',
  15: '节目专辑',
  18: '节目',
}

function getSearchTypeName(searchType) {
  return SEARCH_TYPE_MAP[searchType] || `未知(${searchType})`
}

export default {
  limit: 50,
  total: 0,
  page: 0,
  allPage: 1,
  successCode: 0,
  musicSearch(str, page, limit, searchType = 0, retryNum = 0) {
    if (retryNum > 5) return Promise.reject(new Error('搜索失败'))

    const requestData =
      searchType === 0
        ? {
            comm: {
              _channelid: '0',
              _os_version: '6.2.9200-2',
              ct: '19',
              cv: '2151',
              guid: '1F70E520B2EAA7D25E11760783C53CA9',
              patch: '118',
              psrf_access_token_expiresAt: 0,
              psrf_qqaccess_token: '',
              psrf_qqopenid: '',
              psrf_qqunionid: '',
              tmeAppID: 'qqmusic',
              tmeLoginType: 0,
              uin: '0',
              wid: '7223299733393904640',
            },
            'music.search.SearchCgiService': {
              module: 'music.search.SearchCgiService',
              method: 'DoSearchForQQMusicDesktop',
              param: {
                grp: 1,
                num_per_page: limit,
                page_num: page,
                query: str,
                remoteplace: 'txt.newclient.top',
                search_type: 0,
                searchid: this.getSearchId(),
              },
            },
          }
        : {
            comm: getComm(),
            req: {
              module: 'music.search.SearchCgiService',
              method: 'DoSearchForQQMusicMobile',
              param: {
                search_type: searchType,
                searchid: Math.random().toString().slice(2),
                query: str,
                page_num: page,
                num_per_page: limit,
                highlight: 0,
                nqc_flag: 0,
                multi_zhida: 0,
                cat: 2,
                grp: 1,
                sin: 0,
                sem: 0,
              },
            },
          }

    const searchRequest = signRequest(requestData)
    return searchRequest.then(({ body }) => {
      const req = body?.['music.search.SearchCgiService'] ?? body?.req
      if (!body || !req || body.code != this.successCode || req.code != this.successCode) {
        txLog.warn(
          `request_retry keyword="${str}" page=${page} type=${searchType} code=${body?.code} reqCode=${req?.code} attempt=${retryNum + 1} reason=unknown`
        )
        return this.musicSearch(str, page, limit, searchType, retryNum + 1)
      }
      return req.data
    })
  },
  getSearchId() {
    let guid = ''
    for (let i = 0; i < 32; i++) guid += Math.floor(Math.random() * 16).toString(16)
    return guid.toUpperCase() + String(Math.floor(Math.random() * 100000)).padStart(5, '0')
  },
  handleResult(rawList) {
    if (!rawList || !Array.isArray(rawList)) return []
    const list = []
    rawList.forEach((item) => {
      if (!item.file?.media_mid) return

      let types = []
      let _types = {}
      const file = item.file
      if (file.size_128mp3 != 0) {
        let size = sizeFormate(file.size_128mp3)
        types.push({ type: '128k', size })
        _types['128k'] = {
          size,
        }
      }
      if (file.size_320mp3 !== 0) {
        let size = sizeFormate(file.size_320mp3)
        types.push({ type: '320k', size })
        _types['320k'] = {
          size,
        }
      }
      if (file.size_flac !== 0) {
        let size = sizeFormate(file.size_flac)
        types.push({ type: 'flac', size })
        _types.flac = {
          size,
        }
      }
      if (file.size_hires !== 0) {
        let size = sizeFormate(file.size_hires)
        types.push({ type: 'hires', size })
        _types.hires = {
          size,
        }
      }
      if (file.size_new?.[1] !== 0) {
        let size = sizeFormate(file.size_new[1])
        types.push({ type: 'atmos', size })
        _types.atmos = {
          size,
        }
      }
      if (file.size_new?.[2] !== 0) {
        let size = sizeFormate(file.size_new[2])
        types.push({ type: 'atmos_plus', size })
        _types.atmos_plus = {
          size,
        }
      }
      if (file.size_new?.[0] !== 0) {
        let size = sizeFormate(file.size_new[0])
        types.push({ type: 'master', size })
        _types.master = {
          size,
        }
      }
      let albumId = ''
      let albumName = ''
      if (item.album) {
        albumName = stripHtml(item.album.name)
        albumId = item.album.mid
      }
      list.push({
        id: String(item.id),
        singer: formatSingerName(
          item.singer?.map((s) => ({ ...s, name: stripHtml(s.name) })),
          'name'
        ),
        artists:
          item.singer?.map((s) => ({ id: s.id || s.mid, mid: s.mid, name: stripHtml(s.name) })) ||
          [],
        name: stripHtml(item.title),
        albumName,
        albumId,
        source: 'tx',
        interval: formatPlayTime(item.interval),
        songId: item.id,
        albumMid: item.album?.mid ?? '',
        strMediaMid: item.file.media_mid,
        songmid: item.mid,
        img:
          albumId === '' || albumId === '空'
            ? item.singer?.length
              ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${item.singer[0].mid}.jpg`
              : ''
            : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumId}.jpg`,
        types,
        _types,
        typeUrl: {},
        vid: item.mv?.vid || '',
      })
    })
    return list
  },
  // 按歌曲 mid 精确查详情（pf_song_detail_svr），track_info 喂给 handleResult 转成搜索结果格式。
  // mid 无效（下架/废弃旧 ID）时 track_info 为全空壳，handleResult 会因无 file.media_mid 过滤为空数组。
  searchByMid(mid) {
    const requestObj = httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'post',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; WOW64; Trident/5.0)',
      },
      body: {
        comm: {
          ct: '19',
          cv: '1859',
          uin: '0',
        },
        req: {
          module: 'music.pf_song_detail_svr',
          method: 'get_song_detail_yqq',
          param: {
            song_type: 0,
            song_mid: mid,
          },
        },
      },
    })
    return requestObj.promise.then(({ body }) => {
      const reqCode = body?.req?.code
      const trackInfo = body?.req?.data?.track_info
      console.log(
        `[MID_SEARCH] event=request_done mid=${mid} bodyCode=${body?.code} reqCode=${reqCode} trackId=${trackInfo?.id} trackMid=${trackInfo?.mid ?? 'undefined'} trackName=${trackInfo?.name ?? 'undefined'}`
      )
      if (!body || body.code != 0 || reqCode != 0) return []
      if (!trackInfo) return []
      const list = this.handleResult([trackInfo])
      console.log(`[MID_SEARCH] event=handle_result mid=${mid} listLen=${list.length}`)
      return list
    })
  },
  search(str, page = 1, limit) {
    if (limit == null) limit = this.limit

    const keyword = str.trim()
    // mid 直查：输入形如 QQ 歌曲 mid（00 开头 14 位字母数字，非纯数字）时先按 mid 精确查详情，
    // 命中返回单曲结果；未命中（mid 无效）回退普通关键词搜索。
    if (page === 1 && /^00(?!\d{12}$)[0-9A-Za-z]{12}$/.test(keyword)) {
      return this.searchByMid(keyword).then((list) => {
        if (list.length) {
          this.total = 1
          this.page = 1
          this.allPage = 1
          return { list, allPage: 1, limit, total: 1, source: 'tx' }
        }
        return this.doSearch(str, page, limit)
      })
    }

    return this.doSearch(str, page, limit)
  },
  doSearch(str, page = 1, limit) {
    return this.musicSearch(str, page, limit).then(({ body, meta }) => {
      const rawList = body?.song?.list ?? body?.item_song ?? []
      const list = this.handleResult(rawList)
      this.total = meta?.sum ?? meta?.estimate_sum ?? 0
      this.page = page
      this.allPage = Math.ceil(this.total / limit)

      return Promise.resolve({
        list,
        allPage: this.allPage,
        limit,
        total: this.total,
        source: 'tx',
      })
    })
  },

  searchSinger(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))

    return this.musicSearch(str, page, limit, 1)
      .then(({ body, meta }) => {
        const singerData = body.item_singer || body.singer || []

        const list = this.handleSingerResult(singerData)

        return {
          list,
          total: meta.estimate_sum || 0,
          allPage: Math.ceil((meta.estimate_sum || 0) / limit),
          limit,
          source: 'tx',
        }
      })
      .catch(() => {
        txLog.error(
          `artist_search_failed keyword="${str}" page=${page} attempt=${retryNum} reason=unknown`
        )
        return this.searchSinger(str, page, limit, retryNum)
      })
  },

  async searchAlbum(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))

    try {
      const { body, meta } = await this.musicSearch(str, page, limit, 2)

      let list = this.handleAlbumResult(body.item_album)

      if (list.length > 0) {
        const missingSizeAlbums = list.filter((a) => !a.size)
        if (missingSizeAlbums.length > 0) {
          const sizeResults = await Promise.all(
            missingSizeAlbums.map((item) => this.getAlbumSongCount(item.mid).catch(() => 0))
          )
          missingSizeAlbums.forEach((item, i) => {
            if (sizeResults[i]) item.size = sizeResults[i]
          })
        }
      }

      return {
        list,
        total: meta.estimate_sum || 0,
        allPage: Math.ceil((meta.estimate_sum || 0) / limit),
        limit,
        source: 'tx',
      }
    } catch {
      txLog.error(
        `album_search_failed keyword="${str}" page=${page} attempt=${retryNum} reason=unknown`
      )
      return this.searchAlbum(str, page, limit, retryNum)
    }
  },

  getAlbumSongCount(albumMid, retryNum = 0) {
    if (retryNum > 2) {
      txLog.warn(`album_song_count_failed id=${albumMid} attempt=${retryNum} reason=unknown action=skip`)
      return Promise.resolve(0)
    }

    const request = signRequest({
      comm: getComm(),
      req: {
        module: 'music.musichallAlbum.AlbumSongList',
        method: 'GetAlbumSongList',
        param: {
          albumMid,
          begin: 0,
          num: 1,
        },
      },
    })
    return request
      .then(({ body }) => {
        const bodyCode = body?.code
        const reqCode = body?.req?.code

        if (!body || !body.req || bodyCode != this.successCode || reqCode != this.successCode) {
          txLog.warn(
            `album_song_count_failed id=${albumMid} code=${bodyCode} reqCode=${reqCode} attempt=${retryNum + 1} reason=unknown`
          )

          if (reqCode === 104400 || reqCode === 500003) {
            txLog.warn(`album_song_count_failed id=${albumMid} code=${reqCode} reason=unknown action=skip`)
            return 0
          }

          return this.getAlbumSongCount(albumMid, ++retryNum)
        }
        const totalNum = body.req.data?.totalNum || body.req.data?.total_num || 0

        return totalNum
      })
      .catch(() => {
        txLog.error(
          `album_song_count_failed id=${albumMid} attempt=${retryNum + 1} reason=network`
        )
        return this.getAlbumSongCount(albumMid, ++retryNum)
      })
  },

  handleSingerResult(rawList) {
    if (!rawList) {
      txLog.warn(`artist_parse_failed reason=empty_result action=use_empty_list`)
      return []
    }

    const extractMidFromPicUrl = (picUrl) => {
      if (!picUrl) return ''
      const match = picUrl.match(/M000([A-Za-z0-9]+)/)
      return match ? match[1] : ''
    }

    const result = rawList.map((item) => {
      const mid = item.mid || extractMidFromPicUrl(item.singerPic) || String(item.id || '')
      const picUrl = item.singerPic
        ? item.singerPic.replace(/R\d+x\d+M000/, 'R500x500M000').replace(/_\d+\.jpg$/, '_1.jpg')
        : ''
      return {
        id: mid,
        mid: mid,
        name: stripHtml(item.name || item.singer_name || item.singerName),
        picUrl,
        alias: [],
        albumSize: item.albumNum || item.album_size || 0,
        songNum: item.songNum || item.song_num || 0,
        source: 'tx',
      }
    })

    return result
  },

  handleAlbumResult(rawList) {
    if (!rawList) {
      txLog.warn(`album_parse_failed reason=empty_result action=use_empty_list`)
      return []
    }

    const result = rawList.map((item) => {
      const mid = item.mid || item.albummid || ''
      const cleanName = stripHtml(item.name)
      return {
        id: item.id,
        mid,
        name: cleanName,
        picUrl: item.pic || '',
        artistName: item.singer_list?.[0]?.name || '',
        artistId: item.singer_list?.[0]?.id || 0,
        size:
          item.song_num ||
          item.songNum ||
          item.total_num ||
          item.totalNum ||
          item.total ||
          item.num ||
          0,
        publishTime: item.time_public || '',
        source: 'tx',
      }
    })

    return result
  },
  async searchMv(str, page = 1, limit = 20, retryNum = 0) {
    if (++retryNum > 3) return Promise.reject(new Error('try max num'))
    try {
      const { body, meta } = await this.musicSearch(str, page, limit, 4)
      const rawList = body?.item_mv || body?.mv || []
      const list = rawList.map((item) => {
        const picUrl = item.pic || item.picurl || item.cover_pic || item.cover || ''
        return {
          id: String(item.vid || item.mv_id || item.id || ''),
          name: stripHtml(item.name || item.title || item.mv_name || item.mvname || ''),
          singer: stripHtml(
            formatSingerName(
              item.singer ||
                item.singers ||
                item.singer_list ||
                (item.singername ? [{ name: item.singername }] : []),
              'name'
            )
          ),
          picUrl: picUrl.replace(/^http:/, 'https:'),
          duration: item.duration || item.interval || '',
          playCount: item.playcnt || item.play_count || 0,
          source: 'tx',
          vid: String(item.vid || item.mv_id || item.id || ''),
        }
      })
      const total = meta?.estimate_sum || body?.mv_num || list.length
      return { list, total, allPage: Math.ceil(total / limit), limit, source: 'tx' }
    } catch (error) {
      return this.searchMv(str, page, limit, retryNum)
    }
  },
}
