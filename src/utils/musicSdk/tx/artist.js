import { httpFetch } from '../../request'
import { formatPlayTime, sizeFormate } from '../../index'
import { formatSingerName } from '../utils'
import { signRequest } from './utils'
import { getComm } from './utils/common'
import settingState from '@/store/setting/state'
import { txLog } from '@/utils/txLog'

const CDATA_RE = /<!\[CDATA\[([\s\S]*?)\]\]>/g

/**
 * 专辑歌曲数的补全并发上限。
 *
 * ⚠️ 必须是**小批串行**，绝不能一次全并发（原来是 `Promise.all` 一次发满整页）：
 * QQ 的 `GetAlbumList` 对**每张**专辑都返回 `totalNum: 0`（2026-09-17 实测，
 * `albumList[].totalNum` 恒为 0，`song_num/songNum/total/num` 全无），
 * 所以「专辑行上的 N 首」只能逐张问 `GetAlbumSongList` —— 一页 100 张 = 100 个请求。
 * 实测周杰伦 43 张专辑就是 43 个并发请求，而这会连锁打挂整页：
 *   ① 安卓 OkHttp 单域名并发上限只有 5，多出来的请求全在本地排队；
 *   ② `utils/request.js` 的 15s 超时是**发起即计时**（AbortController 在 fetch 之前就起表），
 *      排在后面的请求还没出网就已经用完 15s → 直接 abort；
 *   ③ 于是同一时刻的其它请求（歌手详情 GetHomepageHeader / 歌曲列表 / 简介）也排在队尾，
 *      一起超时 → 用户看到的「QQ 歌手详情页不加载」，且详情拿不到 songNum，
 *      控制卡只能退回显示已加载条数（用户报的「控制栏只显示当前列表加载了多少首」）。
 * 网易（wy）根本没有这段补全、酷狗（kg）是接口自带 `album.songcount`，所以只有 QQ 中招。
 *
 * 取 4 = 略小于 OkHttp 的单域名上限 5，留一个空位给页面自身的请求（详情 / 歌曲列表）随时插队。
 */
const ALBUM_SIZE_CONCURRENCY = 4

/**
 * 去掉 XML 里的 CDATA 包裹，只留正文。
 * QQ 的歌手百科字段全部是 `<![CDATA[...]]>` 包着的。
 */
const unwrapCdata = (str) => (str || '').replace(CDATA_RE, '$1')

/**
 * 从 QQ 歌手百科 XML 里抠出指定标签的正文。
 *
 * RN 环境没有 DOMParser，只能用正则。百科 XML 的实际结构（周杰伦约 1.6 万字）：
 * <info>
 *   <id>4558</id>
 *   <desc><![CDATA[ 完整简介 ]]></desc>
 *   <basic>
 *     <item><key><![CDATA[外文名]]></key><value><![CDATA[Jay Chou]]></value></item>
 *     ... 别名 / 国籍 / 出生地 / 职业 / 生日 / 出道日期 / 主要成就 / 代表作品 ...
 *   </basic>
 *   <other>
 *     <item><key><![CDATA[从艺历程]]></key><value><![CDATA[...]]></value></item>
 *     ... 获奖记录 / 个人生活 ...
 *   </other>
 * </info>
 *
 * ⚠️ `wiki` 是整坨 XML，不能直接当简介用，必须取 <desc> 这一段。
 */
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
      txLog.error(`artist_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`)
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

      /*
        ⚠️ `Info.BaseInfo.Name` 是**歌手主页上的自定义名**，主页没配名字时它就是个空字符串，
        而此时 `Info.Singer.Name` 一定有值。实测（2026-09-18）：
          周杰伦  → BaseInfo.Name「周杰伦」      / Info.Singer.Name「周杰伦」
          陈奕迅  → BaseInfo.Name「陈奕迅所长」  / Info.Singer.Name「陈奕迅」
          孙燕姿  → BaseInfo.Name 为空串（主页没配）→ 只认 BaseInfo 时整页没有歌手名
        所以必须把 `Info.Singer.Name` 作为第二兜底，否则「歌手名字没了」。
      */
      const artistName =
        baseInfo.Name ||
        infoSinger.Name ||
        infoSinger.name ||
        singerInfo.name ||
        data.singer_name ||
        ''
      const artistPicUrl = baseInfo.Avatar || singerInfo.pic || data.singer_pic || ''
      // ⚠️ 实测 GetHomepageHeader 的 Info.BaseInfo 里**没有** Desc 字段
      // （只有 IsHost / IsSinger / EncryptedUin / Name / Avatar / BackgroundImage ...），
      // 所以这里恒为空、必然走下面的 getSingerDesc 兜底。别再指望从 BaseInfo 拿简介。
      let artistDesc = baseInfo.Desc || data.singer_desc || ''

      // ⚠️ GetHomepageHeader 不返回歌曲数 / 专辑数（Info 里只有 FansNum / FollowNum 之类），
      // 只能另外问两个列表接口的 total。num 传 1 只为取数，不解析列表。
      // 数量拿不到不影响详情展示，统一 catch 降级为 0。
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
      txLog.error(`artist_songs_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`)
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
          order: order === 'hot' ? 1 : 2,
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
      txLog.error(`artist_albums_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`)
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
        // ⚠️ 分批串行，不能改成 Promise.all 一次全发（原因见 ALBUM_SIZE_CONCURRENCY 的注释：
        // 一次全发会把 OkHttp 的单域名连接占满，导致同页的详情 / 歌曲列表请求排队到 15s 超时）。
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
      txLog.error(`artist_similar_request_failed artistMid=${artistMid} stage=validate reason=invalid_param`)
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

    // ⚠️ 参数名是 wiki_singer / ex_singer / group_singer / pic / photos，而且必须是整数 1。
    // 写成 groups / wikis（老代码就这么写的）或传布尔 true，接口都不报错，只是 wiki 恒为 "";
    // 传 true 还会直接返回 code 10006。正确参数名参考后端的
    // API/QQMusicApi-new/qqmusic_api/modules/singer.py 的 get_desc()。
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
          // wiki 是 XML，要取里面的 <desc>；拿不到再退回 ex_info.desc（短简介）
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

  // 歌手歌曲总数。GetHomepageHeader 不返回歌曲数，只能单独问歌曲列表接口的 total。
  // num 传 1 只为取 totalNum，不解析列表本身。拿不到统一降级为 0。
  getSongCount(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.warn(`artist_song_count_request_failed artistMid=${artistMid} stage=validate reason=invalid_param action=skip`)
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

  // 歌手专辑总数。GetHomepageHeader 不返回专辑数，只能单独问专辑列表接口的 total。
  // num 传 1 只为取 total，不解析列表本身。拿不到统一降级为 0。
  getAlbumCount(artistMid, retryNum = 0) {
    if (!artistMid || artistMid === 'undefined' || artistMid === '') {
      txLog.warn(`artist_album_count_request_failed artistMid=${artistMid} stage=validate reason=invalid_param action=skip`)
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
