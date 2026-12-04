import { httpFetch } from '../../request'
import musicSearch from './musicSearch'
import tipSearch from './tipSearch'
import { searchLog } from '@/utils/log'

const log = searchLog

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36'
const headers = {
  'user-agent': UA,
  accept: '*/*',
  'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8,en-GB;q=0.7,en-US;q=0.6',
}
const formatPlayTime = (seconds) => {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

async function getCid(bvid, aid) {
  const params = bvid ? { bvid } : { aid }
  try {
    const requestObj = httpFetch('https://api.bilibili.com/x/web-interface/view', {
      headers,
      params,
    })
    const { body } = await requestObj.promise
    const data = typeof body === 'string' ? JSON.parse(body) : body
    return data
  } catch (err) {
    log.error(`cid_fetch_failed source=bilibili stage=fetch reason=network`)
    throw err
  }
}
const createPageMusic = (data, page, index) => {
  const bvid = data?.bvid
  const aid = data?.aid
  return {
    name: page.part || `P${index + 1}`,
    singer: data?.owner?.name || '',
    source: 'bilibili',
    songmid: `bilibili_${bvid || aid}_${page.cid}`,
    albumId: `album_bilibili_${bvid || aid}`,
    interval: formatPlayTime(page.duration || 0),
    albumName: data?.title || '',
    img: data?.pic?.startsWith('//') ? `http:${data.pic}` : data?.pic || '',
    types: [{ type: '192k', size: 'UNKNOWN' }],
    _types: { '192k': { size: 'UNKNOWN' } },
    meta: {
      qualitys: [{ type: '192k', size: 'UNKNOWN' }],
      _qualitys: { '192k': { size: 'UNKNOWN' } },
    },
    _bilibiliData: { bvid, aid, cid: page.cid },
  }
}

async function getBilibiliPlaylistDetail(id) {
  const value = String(id).replace(/^bilibili_/, '')
  const data = (
    await getCid(
      value.startsWith('BV') ? value : undefined,
      value.startsWith('BV') ? undefined : value
    )
  )?.data
  if (!data) throw new Error('获取哔哩哔哩视频详情失败')
  const pages =
    Array.isArray(data.pages) && data.pages.length
      ? data.pages
      : [{ cid: data.cid, page: 1, part: data.title, duration: data.duration }]
  return {
    list: pages.map((page, index) => createPageMusic(data, page, index)),
    source: 'bilibili',
    total: pages.length,
    page: 1,
    limit: pages.length,
    maxPage: 1,
    key: null,
    id: String(id),
    info: {
      name: data.title || '',
      img: data.pic?.startsWith('//') ? `http:${data.pic}` : data.pic || '',
      desc: data.desc || '',
      author: data.owner?.name || '',
    },
  }
}

async function getBilibiliMusicUrl(musicInfo, type) {
  let bilibiliData = musicInfo?._bilibiliData || musicInfo?.meta?._bilibiliData
  let bvid = musicInfo?.bvid || bilibiliData?.bvid
  let aid = musicInfo?.aid || bilibiliData?.aid
  let cid = bilibiliData?.cid

  if (!bvid && !aid) {
    const songmid = musicInfo?.songmid || musicInfo?.id
    if (songmid) {
      const match = songmid.match(/^bilibili[_]?(.*)$/)
      if (match) {
        const id = match[1]
        if (id.startsWith('BV')) {
          bvid = id
        } else {
          aid = id
        }
      } else {
        log.error(`songid_parse_failed source=bilibili stage=parse_songmid reason=parse_failed`)
      }
    } else {
      log.error(`songid_parse_failed source=bilibili stage=parse_songmid reason=invalid_param`)
    }
  }

  let cidRes = null

  if (!cid) {
    try {
      cidRes = await getCid(bvid, aid)
      cid = cidRes?.data?.cid

      if (!cid) {
        log.error(`cid_fetch_failed source=bilibili stage=parse_cid reason=empty_result`)
      }
    } catch (err) {
      log.error(`cid_fetch_failed source=bilibili stage=fetch reason=network`)
      throw err
    }
  }

  if (!cidRes) {
    try {
      cidRes = await getCid(bvid, aid)
    } catch {
      log.warn(`video_detail_failed source=bilibili stage=duration_fix reason=network action=skip`)
    }
  }

  if (cidRes?.data?.pages && Array.isArray(cidRes.data.pages)) {
    const pages = cidRes.data.pages
    if (pages.length > 1) {
      const currentPage = pages.find((page) => page.cid === cid)
      if (currentPage) {
        if (musicInfo && currentPage.duration) {
          musicInfo.interval = currentPage.duration
        }
      } else {
        log.warn(
          `page_match_failed source=bilibili stage=duration_fix reason=not_found action=skip`
        )
      }
    }
  }

  const params = {
    ...(bvid ? { bvid } : { aid }),
    cid,
    fnval: 16,
  }

  let requestObj
  try {
    requestObj = httpFetch('https://api.bilibili.com/x/player/playurl', {
      headers,
      params,
    })
  } catch (err) {
    log.error(`request_failed source=bilibili stage=create_request reason=unknown`)
    throw err
  }

  let responseBody
  try {
    const response = await requestObj.promise
    responseBody = response.body
  } catch (err) {
    log.error(`request_failed source=bilibili stage=fetch_play_url reason=network`)
    throw err
  }

  let data
  try {
    if (typeof responseBody === 'string') {
      data = JSON.parse(responseBody)
    } else {
      data = responseBody
    }
  } catch (err) {
    log.error(`parse_failed source=bilibili stage=json_parse reason=parse_failed`)
    throw err
  }

  if (!data) {
    log.error(`parse_failed source=bilibili stage=response_validate reason=empty_result`)
    throw new Error('响应数据为空')
  }

  if (data.code !== undefined && data.code !== 0) {
    log.error(`request_failed source=bilibili stage=api_response code=${data.code} reason=unknown`)
    throw new Error('API错误: ' + (data.message || '未知错误'))
  }

  if (!data.data) {
    log.error(`parse_failed source=bilibili stage=data_validate reason=empty_result`)
    throw new Error('无数据返回')
  }

  let url = ''

  if (
    data.data?.dash?.audio &&
    Array.isArray(data.data.dash.audio) &&
    data.data.dash.audio.length > 0
  ) {
    const audios = data.data.dash.audio

    audios.sort((a, b) => a.bandwidth - b.bandwidth)
    const len = audios.length

    const findBestUrl = (audioList) => {
      for (const audio of audioList) {
        const candidateUrl = audio.baseUrl || audio.base_url
        if (candidateUrl) {
          if (candidateUrl.includes('mcdn.bilivideo')) {
            return candidateUrl
          }
        }
      }
      for (const audio of audioList) {
        const candidateUrl = audio.baseUrl || audio.base_url
        if (candidateUrl) {
          return candidateUrl
        }
      }
      return null
    }

    let selectedAudios = []

    switch (type) {
      case '64k':
        selectedAudios = audios.filter((a) => a.id === 30216)
        if (selectedAudios.length === 0) selectedAudios = [audios[0]]
        break
      case '132k':
        selectedAudios = audios.filter((a) => a.id === 30232)
        if (selectedAudios.length === 0) selectedAudios = [audios[Math.min(1, len - 1)]]
        break
      case '192k':
        selectedAudios = audios.filter((a) => a.id === 30280)
        if (selectedAudios.length === 0) selectedAudios = [audios[len - 1]]
        break
      default:
        selectedAudios = [audios[len - 1]]
    }

    url = findBestUrl(selectedAudios) || findBestUrl(audios)

    const isMcdn = url && url.includes('mcdn.bilivideo')
    if (!isMcdn && url) {
      for (let retry = 0; retry < 2; retry++) {
        try {
          const retryReq = await httpFetch('https://api.bilibili.com/x/player/playurl', {
            headers,
            params: { ...(bvid ? { bvid } : { aid }), cid, fnval: 16 },
          })
          const retryData =
            typeof retryReq.body === 'string' ? JSON.parse(retryReq.body) : retryReq.body
          const retryAudios = retryData?.data?.dash?.audio
          if (retryAudios && retryAudios.length > 0) {
            const retryUrl = findBestUrl(retryAudios)
            if (retryUrl && retryUrl.includes('mcdn.bilivideo')) {
              url = retryUrl
              break
            }
          }
        } catch {
          log.warn(
            `mcdn_retry_failed source=bilibili attempt=${retry + 1} reason=network action=use_first_url`
          )
        }
      }
    }
  } else if (data.data?.durl && Array.isArray(data.data.durl) && data.data.durl.length > 0) {
    url = data.data.durl[0].url
  } else {
    log.error(`parse_failed source=bilibili stage=extract_url reason=empty_result`)
  }

  if (!url) {
    log.error(`url_extract_failed source=bilibili stage=extract_url reason=empty_result`)
    throw new Error('无法获取音频链接')
  }

  let host = 'upos-sz-mirror08c.bilivideo.com'
  try {
    const protoEndIndex = url.indexOf('://')
    if (protoEndIndex >= 0) {
      const pathStartIndex = url.indexOf('/', protoEndIndex + 3)
      if (pathStartIndex >= 0) {
        host = url.substring(protoEndIndex + 3, pathStartIndex)
      } else {
        host = url.substring(protoEndIndex + 3)
      }
    }
  } catch {
    log.warn(
      `host_parse_failed source=bilibili stage=parse_host reason=parse_failed fallback=default_host`
    )
  }

  const _headers = {
    'user-agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.63',
    accept: '*/*',
    host: host,
    'accept-encoding': 'gzip, deflate, br',
    connection: 'keep-alive',
    referer: `https://www.bilibili.com/video/${bvid || bilibiliData?.bvid || aid || bilibiliData?.aid || ''}`,
  }

  const result = { url, headers: _headers }
  return result
}

const bilibili = {
  musicSearch,
  tipSearch,

  songList: {
    sortList: [],
    getTags() {
      return Promise.resolve({
        tags: [],
        hotTag: [],
      })
    },
    getList() {
      return Promise.resolve({
        list: [],
        total: 0,
        page: 1,
        limit: 30,
        maxPage: 0,
        key: null,
      })
    },
    getListDetail(id) {
      return getBilibiliPlaylistDetail(id)
    },
    search() {
      return Promise.resolve({
        list: [],
        total: 0,
        limit: 30,
        source: 'bilibili',
      })
    },
  },

  getMusicUrl(songInfo, type) {
    const bilibiliType = '192k'

    const requestObj = new Object()
    requestObj.promise = getBilibiliMusicUrl(songInfo, bilibiliType)
      .then((result) => {
        const finalResult = { url: result?.url, headers: result?.headers, type }
        return finalResult
      })
      .catch((err) => {
        log.error(`load_url_failed source=bilibili stage=get_music_url reason=unknown`)
        throw err
      })
    return requestObj
  },

  getPic(songInfo) {
    const requestObj = new Object()
    requestObj.promise = Promise.resolve(songInfo?.img || '')
    return requestObj
  },

  getLyric(songInfo) {
    const requestObj = new Object()
    requestObj.promise = Promise.resolve({ lyric: '[00:00.00] 哔哩哔哩 (゜-゜)つロ 干杯~' })
    return requestObj
  },

  getMusicDetailPageUrl(songInfo) {
    const bvid =
      songInfo?.bvid || songInfo?._bilibiliData?.bvid || songInfo?.meta?._bilibiliData?.bvid || ''
    if (bvid) {
      return `https://www.bilibili.com/video/${bvid}`
    }
    const aid =
      songInfo?.aid || songInfo?._bilibiliData?.aid || songInfo?.meta?._bilibiliData?.aid || ''
    if (aid) {
      return `https://www.bilibili.com/video/av${aid}`
    }
    return ''
  },
}

export default bilibili
