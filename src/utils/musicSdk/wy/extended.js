import { httpFetch } from '../../request'
import { eapi, weapi } from './utils/crypto'
import musicDetailApi from './musicDetail'
import musicSearch from './musicSearch'
import settingState from '@/store/setting/state'
import RNFetchBlob from 'rn-fetch-blob'
import { log } from '@/utils/log'
import { hash, stat } from '@/utils/fs'
import userState from '@/store/user/state'

let requestSequence = 0

const request = async (url, data = {}) => {
  const startedAt = Date.now()
  const traceId = `wy-ext-${Date.now().toString(36)}-${++requestSequence}`
  const cookie = settingState.setting['common.wy_cookie']
  if (!cookie) throw new Error('未设置网易云 Cookie')

  const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
  let response
  try {
    response = await httpFetch(`https://music.163.com/weapi${url}`, {
      method: 'post',
      headers: {
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({ ...data, csrf_token: csrfToken || '' }),
    }).promise
  } catch (error) {
    log.error(
      `SEARCH request_failed source=wy stage=${url} traceId=${traceId} reason=${toLogReason(error, 'network')} elapsed=${Date.now() - startedAt}ms`
    )
    throw error
  }

  const { body, statusCode } = response
  const isCloudDetailResponse = url === '/v1/cloud/get/byids' && Array.isArray(body)
  if (statusCode !== 200 || (body?.code !== 200 && !isCloudDetailResponse)) {
    const message = body?.message || '网易云请求失败'
    const reason =
      statusCode >= 500 ? 'http_status_5xx' : statusCode >= 400 ? 'http_status_4xx' : 'unknown'
    log.error(
      `SEARCH request_failed source=wy stage=${url} traceId=${traceId} code=${statusCode} reason=${reason} elapsed=${Date.now() - startedAt}ms response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
    )
    throw new Error(message)
  }
  return body
}

const getErrorMessage = (error) => {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const message = error.message || error.msg || error.error
    if (typeof message === 'string') return message
    try {
      return JSON.stringify(error)
    } catch {}
  }
  return String(error)
}

const toLogReason = (error, fallback = 'unknown') => {
  const text = getErrorMessage(error)
  if (/超时|timeout/i.test(text)) return 'timeout'
  if (/登录状态已过期|cookie/i.test(text)) return 'cookie_expired'
  if (/HTTP\s*5\d\d/.test(text)) return 'http_status_5xx'
  if (/HTTP\s*4\d\d/.test(text)) return 'http_status_4xx'
  if (/无法连接|无法访问|network|connect/i.test(text)) return 'network'
  return fallback
}

const uploadRequest = async (url, data, crypto = 'eapi', timeout = 15000) => {
  const cookie = settingState.setting['common.wy_cookie']
  if (!cookie) throw new Error('未设置网易云 Cookie')
  const startedAt = Date.now()
  const traceId = `wy-upload-${Date.now().toString(36)}-${++requestSequence}`
  const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
  const endpoint =
    crypto === 'weapi'
      ? `https://music.163.com/weapi${url}`
      : `https://interfacepc.music.163.com/eapi${url}`
  try {
    const { body, statusCode } = await httpFetch(endpoint, {
      timeout,
      method: 'post',
      headers: {
        'User-Agent': 'NeteaseMusic/9.1.65.240927161425 (Linux; Android 14)',
        Referer: 'https://music.163.com',
        cookie,
      },
      form:
        crypto === 'weapi'
          ? weapi({ ...data, csrf_token: csrfToken || '' })
          : eapi(`/api${url}`, data),
    }).promise
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(
        body?.message || body?.msg || `HTTP ${statusCode}，业务码 ${body?.code ?? '缺失'}`
      )
    }
    return body
  } catch (error) {
    const message = getErrorMessage(error)
    log.error(
      `LIBRARY cloud_upload_failed platform=wy stage=${url} crypto=${crypto} traceId=${traceId} reason=${toLogReason(message)} elapsed=${Date.now() - startedAt}ms`
    )
    throw error instanceof Error ? error : new Error(message)
  }
}

const normalizeRadioList = (body) => {
  const candidates = [
    body?.djRadios,
    body?.data,
    body?.result,
    body?.data?.list,
    body?.data?.dailySongs,
    body?.data?.songs,
    body?.data?.data,
  ]
  return candidates.find(Array.isArray) || []
}
const readCloudList = (body) => {
  if (Array.isArray(body?.data)) return body.data
  if (Array.isArray(body?.data?.list)) return body.data.list
  return []
}

const readCloudUrl = (body) => {
  const data = Array.isArray(body?.data) ? body.data[0] : body?.data
  const nested = Array.isArray(data?.data) ? data.data[0] : data?.data
  return data?.url || data?.downloadUrl || nested?.url || nested?.downloadUrl || body?.url || ''
}

const EAPI_UA = 'NeteaseMusic/9.1.65.240927161425 (Linux; Android 14)'

const readCookieField = (cookie, key) => {
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${key}=([^;]*)`))
  return match?.[1] ?? ''
}

/*
  NetEase eapi endpoints require a `header` object inside the payload
  (see API/api-enhanced/util/request.js:422). Without it the server rejects the
  request, the cloud URL is never returned, and the player falls back to another
  platform for a song that only exists on the user's cloud drive.
*/
const buildEapiHeader = (cookie) => {
  const header = {
    osver: readCookieField(cookie, 'osver') || '14',
    deviceId: readCookieField(cookie, 'deviceId') || readCookieField(cookie, 'sDeviceId') || `${Date.now()}`,
    os: readCookieField(cookie, 'os') || 'android',
    appver: readCookieField(cookie, 'appver') || '8.20.20.231215173437',
    versioncode: readCookieField(cookie, 'versioncode') || '140',
    mobilename: readCookieField(cookie, 'mobilename') || '',
    buildver: readCookieField(cookie, 'buildver') || String(Date.now()).slice(0, 10),
    resolution: readCookieField(cookie, 'resolution') || '1920x1080',
    __csrf: readCookieField(cookie, '__csrf') || readCookieField(cookie, '_csrf'),
    channel: readCookieField(cookie, 'channel') || 'xiaomi',
  }
  const musicU = readCookieField(cookie, 'MUSIC_U')
  const musicA = readCookieField(cookie, 'MUSIC_A')
  if (musicU) header.MUSIC_U = musicU
  if (musicA) header.MUSIC_A = musicA
  return header
}

const requestCloudPlayerUrl = async (songId, cookie) => {
  const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
  const { body, statusCode } = await httpFetch(
    'https://music.163.com/weapi/song/enhance/player/url/v1',
    {
      method: 'post',
      headers: {
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({
        ids: `[${songId}]`,
        level: 'standard',
        encodeType: 'flac',
        csrf_token: csrfToken || '',
      }),
    }
  ).promise
  if (statusCode !== 200 || body?.code !== 200) return ''
  const data = Array.isArray(body.data) ? body.data[0] : body.data
  return data?.url || ''
}

export default {
  async getPersonalFm() {
    const startedAt = Date.now()
    try {
      const body = await request('/v1/radio/get')
      const songs = normalizeRadioList(body)
      const ids = songs.map((song) => song?.id).filter(Boolean)
      const list = ids.length ? (await musicDetailApi.getList(ids, 0, true)).list : []
      return list
    } catch (error) {
      log.error(
        `SEARCH fm_load_failed source=wy stage=api_request reason=${toLogReason(error)} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getNewAlbums(limit = 30, offset = 0, area = 'ALL') {
    const startedAt = Date.now()
    try {
      const body = await request('/album/new', { limit, offset, total: true, area })
      const list = Array.isArray(body?.albums) ? body.albums : []
      return { list, total: body?.total || 0 }
    } catch (error) {
      log.error(
        `SEARCH latest_albums_load_failed source=wy stage=api_request limit=${limit} offset=${offset} reason=${toLogReason(error)} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getCloudSongs(limit = 100, offset = 0) {
    return request('/v1/cloud/get', { limit, offset })
  },

  async getCloudMusicList(limit = 100, offset = 0) {
    const startedAt = Date.now()
    try {
      const body = await this.getCloudSongs(limit, offset)
      const records = readCloudList(body)
      const songs = records.map((record) => record?.simpleSong).filter(Boolean)
      const list = await musicDetailApi.filterList({
        songs,
        privileges: [],
        forceQualityDetail: true,
      })
      /*
        A cloud record carries two ids: `songId` is the cloud file id, while
        `simpleSong.id` is the catalog id it was matched to. They differ for
        matched uploads, so indexing only by `songId` and looking up by the
        catalog id produced a wrong cloudSongId and the direct link always failed.
        Index both ids; the cloud id always wins.
      */
      const recordById = new Map()
      for (const record of records) {
        const cloudSongId = record?.songId ?? record?.simpleSong?.id
        if (cloudSongId == null) continue
        if (!recordById.has(String(cloudSongId))) recordById.set(String(cloudSongId), record)
        const matchedSongId = record?.simpleSong?.id
        if (matchedSongId != null && !recordById.has(String(matchedSongId))) {
          recordById.set(String(matchedSongId), record)
        }
      }
      const result = list.map((musicInfo) => {
        const record = recordById.get(String(musicInfo.meta.songId))
        const cloudSongId = record?.songId ?? record?.simpleSong?.id ?? musicInfo.meta.songId
        return {
          ...musicInfo,
          id: `wy_cloud_${cloudSongId}`,
          meta: {
            ...musicInfo.meta,
            cloudSongId,
            isCloudMusic: true,
          },
        }
      })
      return result
    } catch (error) {
      log.error(
        `SEARCH cloud_list_load_failed source=wy stage=api_request limit=${limit} offset=${offset} reason=${toLogReason(error)} elapsed=${Date.now() - startedAt}ms`
      )
      throw error
    }
  },

  async getCloudMusicUrl(id) {
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) {
      console.log(`WY_CLOUD_HTTP event=failed songId=${id} reason=no_cookie`)
      throw new Error('未设置网易云 Cookie')
    }
    const songId = String(id)
    const eapiPath = '/api/cloud/dowonload'
    const startedAt = Date.now()
    console.log(`WY_CLOUD_HTTP event=request songId=${songId} endpoint=/eapi/cloud/dowonload`)
    const { body, statusCode } = await httpFetch(
      'https://interfacepc.music.163.com/eapi/cloud/dowonload',
      {
        method: 'post',
        headers: {
          'User-Agent': EAPI_UA,
          Referer: 'https://music.163.com',
          cookie,
        },
        form: eapi(eapiPath, { songId, header: buildEapiHeader(cookie) }),
      }
    ).promise
    const url = readCloudUrl(body)
    const elapsed = Date.now() - startedAt
    if (statusCode === 200 && url) {
      const successMsg = `WY_CLOUD_HTTP event=success songId=${songId} elapsed=${elapsed}ms status=${statusCode} code=${
        body?.code ?? 'none'
      } url=${url}`
      console.log(successMsg)
      log.info(successMsg)
      return url
    }

    const failedMsg = `WY_CLOUD_HTTP event=failed songId=${songId} elapsed=${elapsed}ms status=${statusCode} code=${
      body?.code ?? 'none'
    } hasUrl=${Boolean(url)} message=${body?.message || body?.msg || 'none'} action=try_player_url`
    console.log(failedMsg)
    log.error(failedMsg)
    log.warn(
      `LIBRARY cloud_url_failed platform=wy songId=${songId} status=${statusCode} code=${body?.code ?? 'none'} message=${body?.message || body?.msg || 'none'} action=try_player_url`
    )
    const fallbackUrl = await requestCloudPlayerUrl(songId, cookie).catch(() => '')
    if (fallbackUrl) {
      console.log(`WY_CLOUD_HTTP event=fallback_success songId=${songId} url=${fallbackUrl}`)
      return fallbackUrl
    }
    console.log(`WY_CLOUD_HTTP event=fallback_failed songId=${songId}`)
    throw new Error(body?.message || body?.msg || '获取云盘播放链接失败')
  },

  async deleteCloudSong(id) {
    return request('/cloud/del', { songIds: [id] })
  },

  async getCloudDetail(ids) {
    return request('/v1/cloud/get/byids', { songIds: ids.map(String) })
  },

  async getUserRadios(uid) {
    const body = await request('/djradio/get/byuser', { userId: uid })
    return normalizeRadioList(body)
  },

  async getHotRadios(cateId = 0, limit = 30, offset = 0) {
    const body = cateId
      ? await request('/djradio/hot', { cateId, limit, offset })
      : await request('/djradio/recommend/v1')
    return normalizeRadioList(body)
  },

  async uploadCloudFile(path, filename, options = {}) {
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) throw new Error('未设置网易云 Cookie')
    const fileInfo = await stat(path)
    const size = Number(fileInfo.size)
    if (!size) throw new Error('上传文件为空')
    const md5 = await hash(path, 'md5')
    const { onProgress, metadata = {}, matchSongId } = options
    const ext = filename.includes('.') ? filename.split('.').pop() : 'mp3'
    const bitrate = '999000'
    const song = metadata.name || filename.replace(/\.[^.]+$/, '')
    const artist = metadata.singer || '未知艺术家'
    const album = metadata.albumName || '未知专辑'
    const check = await uploadRequest('/cloud/upload/check', {
      bitrate,
      ext: '',
      length: size,
      md5,
      songId: '0',
      version: 1,
    })

    let cloudSongId
    let published
    let resultType = 'uploaded'
    if (!check.needUpload) {
      const importCheck = await uploadRequest('/cloud/upload/check/v2', {
        uploadType: 0,
        songs: JSON.stringify([{ md5, songId: matchSongId || -2, bitrate, fileSize: size }]),
      })
      const importInfo = importCheck.data?.[0]
      if (!importInfo || importInfo.upload === 2) throw new Error('网易云盘不允许导入此文件')
      const imported = await uploadRequest('/cloud/user/song/import', {
        uploadType: 0,
        songs: JSON.stringify([
          {
            songId: importInfo.songId,
            bitrate,
            song,
            artist,
            album,
            fileName: `${song}.${ext}`,
          },
        ]),
      })
      cloudSongId = imported.data?.[0]?.songId || importInfo.songId
      if (!cloudSongId) throw new Error('网易云盘导入成功但未返回歌曲 ID')
      published = imported
      resultType = 'imported'
      onProgress?.(size, size)
    } else {
      const token = await uploadRequest('/nos/token/alloc', {
        bucket: '',
        ext,
        filename,
        local: false,
        nos_product: 3,
        type: 'audio',
        md5,
      })
      const result = token.result || {}
      if (!result.resourceId) throw new Error('获取云盘上传 token 失败')
      const bucket = 'jd-musicrep-privatecloud-audio-public'
      const uploadToken = await uploadRequest(
        '/nos/token/alloc',
        {
          bucket,
          ext,
          filename,
          local: false,
          nos_product: 3,
          type: 'audio',
          md5,
        },
        'weapi'
      )
      const uploadResult = uploadToken.result || {}
      if (!uploadResult.objectKey || !uploadResult.token) throw new Error('获取文件上传 token 失败')
      const lbsResponse = await httpFetch(
        `https://wanproxy.127.net/lbs?version=1.0&bucketname=${bucket}`
      ).promise
      const lbs = lbsResponse.body
      const uploadUrl = lbs?.upload?.[0]
      if (lbsResponse.statusCode !== 200 || !uploadUrl) {
        throw new Error(`获取上传服务器地址失败（HTTP ${lbsResponse.statusCode}）`)
      }
      const contentTypes = {
        flac: 'audio/flac',
        m4a: 'audio/mp4',
        ogg: 'audio/ogg',
        wav: 'audio/wav',
      }
      const uploadTask = RNFetchBlob.fetch(
        'POST',
        `${uploadUrl}/${bucket}/${uploadResult.objectKey.replace(/\//g, '%2F')}?offset=0&complete=true&version=1.0`,
        {
          'x-nos-token': uploadResult.token,
          'Content-MD5': md5,
          'Content-Type': contentTypes[ext?.toLowerCase()] || 'audio/mpeg',
          'Content-Length': String(size),
        },
        RNFetchBlob.wrap(path)
      )
      uploadTask.uploadProgress({ interval: 500 }, (uploaded, total) => {
        onProgress?.(Number(uploaded), Number(total) || size)
      })
      const uploadResponse = await uploadTask
      const uploadStatus = uploadResponse.info().status
      const uploadBody = uploadResponse.text()
      if (uploadStatus < 200 || uploadStatus >= 300) {
        throw new Error(`NOS 文件上传失败（HTTP ${uploadStatus}）：${uploadBody.slice(0, 200)}`)
      }
      const info = await uploadRequest(
        '/upload/cloud/info/v2',
        {
          md5,
          songid: check.songId,
          filename,
          song,
          album,
          artist,
          bitrate,
          resourceId: result.resourceId,
        },
        'eapi',
        300000
      )
      if (!info.songId) throw new Error(info.message || '提交云盘信息失败')
      cloudSongId = info.songId
      published = await uploadRequest('/cloud/pub/v2', { songid: cloudSongId })
    }

    let catalogSongId = matchSongId
    if (!catalogSongId && song) {
      const keyword = [song, metadata.singer].filter(Boolean).join(' ')
      const searchResult = await musicSearch.search(keyword, 1, 5).catch(() => null)
      const normalizedName = song.trim().toLocaleLowerCase()
      const matchedSong = searchResult?.list?.find(
        (item) => item.name?.trim().toLocaleLowerCase() === normalizedName
      )
      catalogSongId = matchedSong?.meta?.songId
    }
    if (
      userState.wy_uid &&
      cloudSongId &&
      catalogSongId &&
      String(cloudSongId) !== String(catalogSongId)
    ) {
      try {
        await request('/cloud/user/song/match', {
          userId: userState.wy_uid,
          songId: cloudSongId,
          adjustSongId: catalogSongId,
        })
      } catch (error) {
        log.warn(
          `LIBRARY song_match_failed platform=wy cloudSongId=${cloudSongId} catalogSongId=${catalogSongId} reason=${toLogReason(error)} action=continue_import`
        )
      }
    }
    return { ...published, resultType, cloudSongId, catalogSongId, size }
  },
}
