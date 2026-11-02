import { httpFetch } from '../../request'
import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'
import { signRequest } from './utils'
import { getComm, parseTxQualityTypes } from './utils/common'
import { txLog } from '@/utils/txLog'

export default {
  successCode: 0,

  async getAlbumDetail(albumMid, retryNum = 0) {
    if (retryNum > 2) {
      txLog.error(
        `album_detail_request_failed albumMid=${albumMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取专辑详情失败'))
    }

    const requestData = {
      comm: getComm(),
      req: {
        module: 'music.musichallAlbum.AlbumInfoServer',
        method: 'GetAlbumDetail',
        param: {
          albumMId: albumMid,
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
          `album_detail_retry albumMid=${albumMid} bodyCode=${body?.code ?? 'none'} reqCode=${body?.req?.code ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
        )
        return this.getAlbumDetail(albumMid, ++retryNum)
      }

      const data = body.req.data

      return data
    } catch (error) {
      txLog.error(
        `album_detail_request_failed albumMid=${albumMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getAlbumDetail(albumMid, ++retryNum)
    }
  },

  async getAlbumSongPage(albumMid, begin, num, retryNum = 0) {
    if (retryNum > 2) {
      txLog.error(
        `album_page_request_failed albumMid=${albumMid} begin=${begin} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取专辑歌曲失败'))
    }

    const request = signRequest({
      comm: getComm(),
      req: {
        module: 'music.musichallAlbum.AlbumSongList',
        method: 'GetAlbumSongList',
        param: {
          albumMid,
          begin,
          num,
        },
      },
    })

    let body
    try {
      ;({ body } = await request)
    } catch (error) {
      txLog.error(
        `album_page_request_failed albumMid=${albumMid} begin=${begin} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getAlbumSongPage(albumMid, begin, num, retryNum + 1)
    }

    const bodyCode = body?.code
    const reqCode = body?.req?.code

    if (!body || !body.req || bodyCode != this.successCode || reqCode != this.successCode) {
      txLog.warn(
        `album_page_retry albumMid=${albumMid} begin=${begin} bodyCode=${bodyCode ?? 'none'} reqCode=${reqCode ?? 'none'} attempt=${retryNum + 1} maxAttempts=3 reason=unknown`
      )

      if (reqCode === 104400 || reqCode === 500003) {
        txLog.warn(
          `album_page_skipped albumMid=${albumMid} begin=${begin} code=${reqCode} reason=${reqCode === 104400 ? 'auth_failed' : 'invalid_param'} action=skip_retry`
        )
        const error = new Error(`获取专辑详情失败: 错误码${reqCode}`)
        error.nonRetryable = true
        return Promise.reject(error)
      }

      return this.getAlbumSongPage(albumMid, begin, num, retryNum + 1)
    }

    const data = body.req.data
    return {
      data,
      songList: data.songList || data.list || [],
      totalNum: data.totalNum || data.total_num || 0,
    }
  },

  async getAlbum(albumMid, retryNum = 0) {
    if (retryNum > 2) {
      txLog.error(
        `album_request_failed albumMid=${albumMid} attempt=${retryNum} maxAttempts=3 stage=retry_exhausted reason=unknown`
      )
      return Promise.reject(new Error('获取专辑详情失败'))
    }

    const PAGE_SIZE = 100
    const MAX_PAGES = 30

    try {
      const rawSongs = []
      const seenKeys = new Set()
      let firstData = null
      let totalNum = 0
      let begin = 0

      for (let page = 0; page < MAX_PAGES; page++) {
        let pageResult
        try {
          pageResult = await this.getAlbumSongPage(albumMid, begin, PAGE_SIZE)
        } catch (error) {
          if (error?.nonRetryable) return Promise.reject(error)
          if (!rawSongs.length) throw error
          txLog.warn(
            `album_page_failed albumMid=${albumMid} begin=${begin} reason=unknown action=keep_partial`
          )
          break
        }

        if (!firstData) firstData = pageResult.data
        if (pageResult.totalNum) totalNum = pageResult.totalNum

        begin += pageResult.songList.length

        let added = 0
        pageResult.songList.forEach((item) => {
          const songInfo = item.songInfo || item
          const key = songInfo.mid ?? songInfo.id
          if (key != null) {
            if (seenKeys.has(key)) return
            seenKeys.add(key)
          }
          rawSongs.push(item)
          added++
        })

        if (!added) break
        if (totalNum && rawSongs.length >= totalNum) break
      }

      if (!firstData) return Promise.reject(new Error('获取专辑详情失败'))

      rawSongs.sort((a, b) => {
        const ai =
          (a.songInfo ?? a).index_album ??
          (a.songInfo ?? a).index_cd ??
          (a.songInfo ?? a).id ??
          Infinity
        const bi =
          (b.songInfo ?? b).index_album ??
          (b.songInfo ?? b).index_cd ??
          (b.songInfo ?? b).id ??
          Infinity
        return ai - bi
      })

      const list = this.handleResult(rawSongs)

      let detailInfo = null
      try {
        detailInfo = await this.getAlbumDetail(albumMid)
      } catch (e) {
        txLog.warn(`album_detail_fallback albumMid=${albumMid} reason=unknown action=use_default_info`)
      }

      const data = {
        ...firstData,
        songList: rawSongs,
        totalNum: totalNum || firstData.totalNum || firstData.total_num || rawSongs.length,
      }
      const info = this.handleAlbumInfo(data, albumMid, detailInfo)

      return {
        list,
        info,
      }
    } catch (error) {
      txLog.error(
        `album_request_failed albumMid=${albumMid} attempt=${retryNum + 1} maxAttempts=3 stage=api_request reason=unknown`
      )
      return this.getAlbum(albumMid, ++retryNum)
    }
  },

  handleResult(rawList) {
    if (!rawList || !Array.isArray(rawList)) return []

    const list = []
    rawList.forEach((item, index) => {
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
        songmid: songInfo.mid || songInfo.id,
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

  handleAlbumInfo(data, albumMid, detailInfo = null) {
    if (!data) return null

    const songList = data.songList || data.list || []
    const firstSong = songList[0]

    const basicInfo = detailInfo?.basicInfo || detailInfo?.album || {}
    const singers = detailInfo?.singers || detailInfo?.singer?.singerList || []

    const firstSongInfo = firstSong?.songInfo || firstSong
    const toNumericAlbumId = (...candidates) => {
      for (const value of candidates) {
        if (value === null || value === undefined || value === '') continue
        const num = Number(value)
        if (Number.isFinite(num) && num > 0) return num
      }
      return null
    }
    const numericAlbumId = toNumericAlbumId(
      data.albumId,
      basicInfo.albumId,
      firstSongInfo?.album?.id
    )

    const artistName = singers.length
      ? formatSingerName(
          singers.map((s) => ({ name: s.name || s.singerName })),
          'name'
        )
      : formatSingerName(firstSong?.singer || [], 'name')
    const artistObj = singers.length
      ? singers.map((s) => ({
          id: s.id || s.singerId || s.singerMid,
          mid: s.mid || s.singerMid,
          name: s.name || s.singerName,
        }))
      : (firstSong?.singer || []).map((s) => ({ id: s.id || s.mid, mid: s.mid, name: s.name }))

    return {
      id: albumMid,
      mid: albumMid,
      name:
        basicInfo.albumName || data.albumName || firstSong?.album?.name || firstSong?.title || '',
      artist: artistName,
      artistId:
        singers[0]?.id ||
        singers[0]?.singerId ||
        singers[0]?.singerMid ||
        firstSong?.singer?.[0]?.id ||
        '',
      artists: artistObj,
      picUrl: `https://y.gtimg.cn/music/photo_new/T002R500x500M000${albumMid}.jpg`,
      publishTime: basicInfo.time_public || basicInfo.publishDate || data.time_public || '',
      size: data.totalNum || data.total_num || songList.length,
      source: 'tx',
      numericAlbumId,
    }
  },
}
