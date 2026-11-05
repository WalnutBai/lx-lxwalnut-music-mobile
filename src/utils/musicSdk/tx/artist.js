import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'
import { signRequest } from './utils'
import { getComm } from './utils/common'
import settingState from '@/store/setting/state'
import { txLog } from '@/utils/txLog'

const CDATA_RE = /<!\[CDATA\[([\s\S]*?)\]\]>/g

const ALBUM_SIZE_CONCURRENCY = 4

const unwrapCdata = (str) => (str || '').replace(CDATA_RE, '$1')

const extractWikiText = (wiki, tag) => {
  if (!wiki) return ''
  const match = wiki.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))
  return match ? unwrapCdata(match[1]).trim() : ''
}

function getUinFromCookie() {
  const cookie = settingState.setting['common.tx_cookie'] || ''

  if (!cookie) return '0'

  const uinMatch = cookie.match(/uin=o?(\d+)/)
  if (uinMatch) {
    const uin = 'o' + uinMatch[1]

    return uin
  }

  const wxuinMatch = cookie.match(/wxuin=(\d+)/)
  if (wxuinMatch) {
    const uin = 'o' + wxuinMatch[1]

    return uin
  }

  const pUinMatch = cookie.match(/p_uin=o?(\d+)/)
  if (pUinMatch) {
    const uin = 'o' + pUinMatch[1]

    return uin
  }

  txLog.warn(`uin_extract_failed reason=parse_failed action=use_default`)
  return '0'
}

const artistApi = {
  successCode: 0,

  async getDetail(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.error(
        `artist_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`
      )
      return Promise.reject(new Error('歌手ID为空'))
    }

    if (retryNum > 2) {
      txLog.error(
        `artist_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取歌手详情失败'))
    }

    const uin = getUinFromCookie()

    const requestData = {
      comm: getComm(),
      req: {
        module: 'music.UnifiedHomepage.UnifiedHomepageSrv',
        method: 'GetHomepageHeader',
        param: {
          SingerMid: artistMid,
        },
      },
    }

    const request = signRequest(requestData)

    try {
      const { body } = await request

      if (
        !body ||
        !body.req ||
        body.code != this.successCode ||
        body.req.code != this.successCode
      ) {
        txLog.warn(
          `artist_request_retry artistMid=${artistMid} bodyCode=${body?.code ?? 'none'} reqCode=${body?.req?.code ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
        )
        return this.getDetail(artistMid, ++retryNum)
      }

      const data = body.req.data

      const baseInfo = data.Info?.BaseInfo || {}
      const infoSinger = data.Info?.Singer || {}
      const singerInfo = data.singer || {}

      const artistName =
        baseInfo.Name ||
        infoSinger.Name ||
        infoSinger.name ||
        singerInfo.name ||
        data.singer_name ||
        ''
      const artistPicUrl = baseInfo.Avatar || singerInfo.pic || data.singer_pic || ''
      let artistDesc = baseInfo.Desc || data.singer_desc || ''

      const [desc, songNum, albumSize] = await Promise.all([
        artistDesc ? Promise.resolve(artistDesc) : this.getSingerDesc(artistMid).catch(() => ''),
        this.getSongCount(artistMid).catch(() => 0),
        this.getAlbumCount(artistMid).catch(() => 0),
      ])
      artistDesc = desc

      let formattedPicUrl = ''
      if (artistPicUrl) {
        if (artistPicUrl.startsWith('http')) {
          formattedPicUrl = artistPicUrl
        } else if (artistPicUrl.startsWith('/')) {
          formattedPicUrl = 'https://y.gtimg.cn' + artistPicUrl
        } else if (artistPicUrl.match(/^[A-Za-z0-9]+$/)) {
          formattedPicUrl = `https://y.gtimg.cn/music/photo_new/T001R500x500M000${artistPicUrl}.jpg`
        } else {
          formattedPicUrl = artistPicUrl
        }
      }

      return {
        artist: {
          id: baseInfo.EncryptedUin || singerInfo.id || data.singer_id || artistMid,
          mid: singerInfo.mid || data.singer_mid || artistMid,
          name: artistName,
          picUrl: formattedPicUrl,
          alias: data.singer_alias ? data.singer_alias.split('|') : [],
          albumSize: albumSize,
          songNum: songNum,
          briefDesc: artistDesc,
          source: 'tx',
        },
      }
    } catch (error) {
      txLog.error(
        `artist_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getDetail(artistMid, ++retryNum)
    }
  },

  async getSongs(artistMid, order = 'hot', limit = 100, offset = 0, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.error(
        `artist_songs_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`
      )
      return Promise.reject(new Error('歌手ID为空'))
    }

    if (retryNum > 2) {
      txLog.error(
        `artist_songs_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取歌手歌曲失败'))
    }

    const uin = getUinFromCookie()

    const requestData = {
      comm: getComm(),
      req: {
        module: 'musichall.song_list_server',
        method: 'GetSingerSongList',
        param: {
          singerMid: artistMid,
          begin: offset,
          num: limit,
          // ⚠️ order 只有 0=最新 / 1=最热（上游 singer.py OrderType.LATEST/HOT）。
          // 原来「最新」传 2 是无效值，实测服务端会忽略并回落到默认排序。
          order: order === 'hot' ? 1 : 0,
        },
      },
    }

    const request = signRequest(requestData)

    try {
      const { body } = await request

      if (
        !body ||
        !body.req ||
        body.code != this.successCode ||
        body.req.code != this.successCode
      ) {
        txLog.warn(
          `artist_songs_request_retry artistMid=${artistMid} bodyCode=${body?.code ?? 'none'} reqCode=${body?.req?.code ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
        )
        return this.getSongs(artistMid, order, limit, offset, ++retryNum)
      }

      const data = body.req.data
      const list = this.handleSongResult(data.songList || data.list || [])
      const total = data.totalNum || data.total_num || 0

      return {
        list,
        total,
        hasMore: offset + limit < total,
      }
    } catch (error) {
      txLog.error(
        `artist_songs_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getSongs(artistMid, order, limit, offset, ++retryNum)
    }
  },

  async getAlbums(artistMid, limit = 100, offset = 0, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.error(
        `artist_albums_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`
      )
      return Promise.reject(new Error('歌手ID为空'))
    }

    if (retryNum > 2) {
      txLog.error(
        `artist_albums_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取歌手专辑失败'))
    }

    const uin = getUinFromCookie()

    const requestData = {
      comm: getComm(),
      req: {
        module: 'music.musichallAlbum.AlbumListServer',
        method: 'GetAlbumList',
        param: {
          singerMid: artistMid,
          begin: offset,
          num: limit,
        },
      },
    }

    const request = signRequest(requestData)

    try {
      const { body } = await request

      if (
        !body ||
        !body.req ||
        body.code != this.successCode ||
        body.req.code != this.successCode
      ) {
        txLog.warn(
          `artist_albums_request_retry artistMid=${artistMid} bodyCode=${body?.code ?? 'none'} reqCode=${body?.req?.code ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
        )
        return this.getAlbums(artistMid, limit, offset, ++retryNum)
      }

      const data = body.req.data
      const albumList = data.albumList || data.list || []
      const hotAlbums = this.handleAlbumResult(albumList)
      const total = data.total || data.totalNum || data.total_num || albumList.length

      const missingSizeAlbums = hotAlbums.filter((a) => !a.size)
      if (missingSizeAlbums.length > 0) {
        for (let i = 0; i < missingSizeAlbums.length; i += ALBUM_SIZE_CONCURRENCY) {
          const batch = missingSizeAlbums.slice(i, i + ALBUM_SIZE_CONCURRENCY)
          const sizeResults = await Promise.all(
            batch.map((item) => this.getAlbumSongCount(item.mid).catch(() => 0))
          )
          batch.forEach((item, j) => {
            if (sizeResults[j]) item.size = sizeResults[j]
          })
        }
      }

      return {
        hotAlbums,
        hasMore: offset + limit < total,
      }
    } catch (error) {
      txLog.error(
        `artist_albums_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getAlbums(artistMid, limit, offset, ++retryNum)
    }
  },

  async getSimilar(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.error(
        `artist_similar_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`
      )
      return Promise.reject(new Error('歌手ID为空'))
    }

    if (retryNum > 2) {
      txLog.error(
        `artist_similar_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取相似歌手失败'))
    }

    const uin = getUinFromCookie()
    const requestData = {
      comm: getComm({
        uid: uin,
        rom: '',
        resolution: '1080x2340',
        IMEI: '',
        IMEI2: '',
        AndroidID: '',
        OpenUDID: '',
      }),
      req: {
        module: 'music.SimilarSingerSvr',
        method: 'GetSimilarSingerList',
        param: {
          singerMid: artistMid,
          number: 10,
        },
      },
    }

    const request = signRequest(requestData)

    try {
      const { body } = await request

      if (
        !body ||
        !body.req ||
        body.code != this.successCode ||
        body.req.code != this.successCode
      ) {
        txLog.warn(
          `artist_similar_request_retry artistMid=${artistMid} bodyCode=${body?.code ?? 'none'} reqCode=${body?.req?.code ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
        )
        return this.getSimilar(artistMid, ++retryNum)
      }

      const data = body.req.data
      const singerList =
        data.singerlist || data.singerList || data.list || data.similarSingers || []

      const similarArtists = singerList.map((singer) => ({
        id: singer.singerId || singer.id || singer.mid,
        mid: singer.singerMid || singer.mid || singer.id,
        name: singer.singerName || singer.name || '',
        picUrl: singer.singerPic || '',
        source: 'tx',
      }))

      return similarArtists
    } catch (error) {
      txLog.error(
        `artist_similar_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getSimilar(artistMid, ++retryNum)
    }
  },

  handleSongResult(rawList) {
    if (!rawList || !Array.isArray(rawList)) return []

    const list = []
    rawList.forEach((item) => {
      const songInfo = item.songInfo || item

      if (!songInfo.file?.media_mid) {
        return
      }

      let types = []
      let _types = {}
      const file = songInfo.file
      if (file.size_128mp3 != 0) {
        let size = sizeFormate(file.size_128mp3)
        types.push({ type: '128k', size })
        _types['128k'] = { size }
      }
      if (file.size_320mp3 !== 0) {
        let size = sizeFormate(file.size_320mp3)
        types.push({ type: '320k', size })
        _types['320k'] = { size }
      }
      if (file.size_flac !== 0) {
        let size = sizeFormate(file.size_flac)
        types.push({ type: 'flac', size })
        _types.flac = { size }
      }
      if (file.size_hires !== 0) {
        let size = sizeFormate(file.size_hires)
        types.push({ type: 'hires', size })
        _types.hires = { size }
      }
      if (file.size_new?.[1] !== 0) {
        let size = sizeFormate(file.size_new[1])
        types.push({ type: 'atmos', size })
        _types.atmos = { size }
      }
      if (file.size_new?.[2] !== 0) {
        let size = sizeFormate(file.size_new[2])
        types.push({ type: 'atmos_plus', size })
        _types.atmos_plus = { size }
      }
      if (file.size_new?.[0] !== 0) {
        let size = sizeFormate(file.size_new[0])
        types.push({ type: 'master', size })
        _types.master = { size }
      }

      let albumId = ''
      let albumName = ''
      if (songInfo.album) {
        albumName = songInfo.album.name
        albumId = songInfo.album.mid
      }

      const processedSongmid = songInfo.mid || songInfo.id
      const processedMeta = {
        songId: songInfo.id,
        id: songInfo.id,
        mid: songInfo.mid,
        songmid: processedSongmid,
        strMediaMid: songInfo.file.media_mid,
        albumName,
        albumId,
        albumMid: songInfo.album?.mid ?? '',
        vid: songInfo.mv?.vid || '',
        picUrl:
          albumId === '' || albumId === '空'
            ? songInfo.singer?.length
              ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${songInfo.singer[0]?.mid}.jpg`
              : ''
            : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumId}.jpg`,
        qualitys: types,
        _qualitys: _types,
      }

      list.push({
        id: String(songInfo.id),
        singer: formatSingerName(songInfo.singer, 'name'),
        artists:
          songInfo.singer?.map((s) => ({ id: s.id || s.mid, mid: s.mid, name: s.name })) || [],
        name: songInfo.title,
        albumName,
        albumId,
        source: 'tx',
        interval: formatPlayTime(songInfo.interval),
        songId: songInfo.id,
        albumMid: songInfo.album?.mid ?? '',
        strMediaMid: songInfo.file.media_mid,
        songmid: processedSongmid,
        img:
          albumId === '' || albumId === '空'
            ? songInfo.singer?.length
              ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${songInfo.singer[0]?.mid}.jpg`
              : ''
            : `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumId}.jpg`,
        types,
        _types,
        typeUrl: {},
        vid: songInfo.mv?.vid || '',
        meta: processedMeta,
      })
    })

    return list
  },

  handleAlbumResult(rawList) {
    if (!rawList || !Array.isArray(rawList)) return []

    return rawList.map((item) => ({
      id: item.albumID || item.id || item.albumMid,
      mid: item.albumMid || item.mid,
      name: item.albumName || item.name,
      picUrl:
        item.albumMid || item.mid
          ? `https://y.gtimg.cn/music/photo_new/T002R180x180M000${item.albumMid || item.mid}.jpg`
          : '',
      artistName: item.singerName || item.singer_name || '',
      artistId: item.singerMid || item.singer_id || '',
      size: item.totalNum || item.song_num || item.songNum || item.total || item.num || 0,
      publishTime: item.publishDate || item.time_public || '',
      source: 'tx',
    }))
  },

  getSingerDesc(artistMid, retryNum = 0) {
    if (retryNum > 2) {
      txLog.warn(
        `artist_desc_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown action=skip`
      )
      return Promise.resolve('')
    }

    const request = signRequest({
      comm: getComm(),
      req: {
        module: 'music.musichallSinger.SingerInfoInter',
        method: 'GetSingerDetail',
        param: {
          singer_mids: [artistMid],
          group_singer: 1,
          wiki_singer: 1,
          ex_singer: 1,
          pic: 1,
          photos: 1,
        },
      },
    })
    return request
      .then(({ body }) => {
        const bodyCode = body?.code
        const reqCode = body?.req?.code

        if (!body || !body.req || bodyCode != this.successCode || reqCode != this.successCode) {
          txLog.warn(
            `artist_desc_request_retry artistMid=${artistMid} bodyCode=${bodyCode ?? 'none'} reqCode=${reqCode ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
          )
          return this.getSingerDesc(artistMid, ++retryNum)
        }
        const singerList = body.req.data?.singerlist || body.req.data?.singer_list || []
        let desc = ''
        if (singerList.length > 0) {
          const singer = singerList[0]
          desc =
            extractWikiText(singer.wiki, 'desc') ||
            singer.ex_info?.desc ||
            singer.exInfo?.desc ||
            singer.desc ||
            ''
        }

        return desc
      })
      .catch((err) => {
        txLog.error(
          `artist_desc_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
        )
        return this.getSingerDesc(artistMid, ++retryNum)
      })
  },

  getAlbumSongCount(albumMid, retryNum = 0) {
    if (retryNum > 2) {
      txLog.warn(
        `artist_album_songcount_request_failed albumMid=${albumMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown action=skip`
      )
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
            `artist_album_songcount_request_retry albumMid=${albumMid} bodyCode=${bodyCode ?? 'none'} reqCode=${reqCode ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
          )

          if (reqCode === 104400 || reqCode === 500003) {
            txLog.warn(
              `artist_album_songcount_request_skipped albumMid=${albumMid} code=${reqCode} reason=${reqCode === 104400 ? 'auth_failed' : 'invalid_param'} action=skip_retry`
            )
            return 0
          }

          return this.getAlbumSongCount(albumMid, ++retryNum)
        }
        const totalNum = body.req.data?.totalNum || body.req.data?.total_num || 0

        return totalNum
      })
      .catch((err) => {
        txLog.error(
          `artist_album_songcount_request_failed albumMid=${albumMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
        )
        return this.getAlbumSongCount(albumMid, ++retryNum)
      })
  },

  getSongCount(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.warn(
        `artist_song_count_request_failed artistMid=${artistMid} stage=validate reason=invalid_param action=skip`
      )
      return Promise.resolve(0)
    }

    if (retryNum > 2) {
      txLog.warn(
        `artist_song_count_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown action=skip`
      )
      return Promise.resolve(0)
    }

    const request = signRequest({
      comm: getComm(),
      req: {
        module: 'musichall.song_list_server',
        method: 'GetSingerSongList',
        param: {
          singerMid: artistMid,
          begin: 0,
          num: 1,
          order: 1,
        },
      },
    })
    return request
      .then(({ body }) => {
        const bodyCode = body?.code
        const reqCode = body?.req?.code

        if (!body || !body.req || bodyCode != this.successCode || reqCode != this.successCode) {
          txLog.warn(
            `artist_song_count_request_retry artistMid=${artistMid} bodyCode=${bodyCode ?? 'none'} reqCode=${reqCode ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
          )
          return this.getSongCount(artistMid, ++retryNum)
        }
        const total = body.req.data?.totalNum || body.req.data?.total_num || 0
        return total
      })
      .catch((err) => {
        txLog.error(
          `artist_song_count_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
        )
        return this.getSongCount(artistMid, ++retryNum)
      })
  },

  getAlbumCount(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.warn(
        `artist_album_count_request_failed artistMid=${artistMid} stage=validate reason=invalid_param action=skip`
      )
      return Promise.resolve(0)
    }

    if (retryNum > 2) {
      txLog.warn(
        `artist_album_count_request_failed artistMid=${artistMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown action=skip`
      )
      return Promise.resolve(0)
    }

    const request = signRequest({
      comm: getComm(),
      req: {
        module: 'music.musichallAlbum.AlbumListServer',
        method: 'GetAlbumList',
        param: {
          singerMid: artistMid,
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
            `artist_album_count_request_retry artistMid=${artistMid} bodyCode=${bodyCode ?? 'none'} reqCode=${reqCode ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
          )
          return this.getAlbumCount(artistMid, ++retryNum)
        }
        const total =
          body.req.data?.total || body.req.data?.totalNum || body.req.data?.total_num || 0
        return total
      })
      .catch((err) => {
        txLog.error(
          `artist_album_count_request_failed artistMid=${artistMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
        )
        return this.getAlbumCount(artistMid, ++retryNum)
      })
  },
}

export const getDetail = (...args) => artistApi.getDetail(...args)
export const getSongs = (...args) => artistApi.getSongs(...args)
export const getAlbums = (...args) => artistApi.getAlbums(...args)

export default artistApi
