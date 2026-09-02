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
    log.error('[网易扩展][请求异常]', {
      traceId,
      endpoint: url,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }

  const { body, statusCode } = response
  const isCloudDetailResponse = url === '/v1/cloud/get/byids' && Array.isArray(body)
  if (statusCode !== 200 || (body?.code !== 200 && !isCloudDetailResponse)) {
    const message = body?.message || '网易云请求失败'
    log.error('[网易扩展][请求失败]', {
      traceId,
      endpoint: url,
      durationMs: Date.now() - startedAt,
      statusCode,
      bodyCode: body?.code,
      message,
    })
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
    log.info('[网易云盘上传][请求开始]', { traceId, stage: url, crypto, timeout })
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
    log.info('[网易云盘上传][请求响应]', {
      traceId,
      stage: url,
      crypto,
      durationMs: Date.now() - startedAt,
      statusCode,
      bodyCode: body?.code,
      bodyMessage: body?.message || body?.msg,
      bodyKeys: body && typeof body === 'object' ? Object.keys(body).slice(0, 20) : [],
    })
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(
        body?.message || body?.msg || `HTTP ${statusCode}，业务码 ${body?.code ?? '缺失'}`
      )
    }
    return body
  } catch (error) {
    const message = getErrorMessage(error)
    log.error('[网易云盘上传][请求失败]', {
      traceId,
      stage: url,
      crypto,
      durationMs: Date.now() - startedAt,
      message,
    })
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
  return data?.url || data?.downloadUrl || body?.url || ''
}

export default {
  async getPersonalFm() {
    const startedAt = Date.now()
    log.info('[网易私人FM][开始加载]')
    try {
      const body = await request('/v1/radio/get')
      const songs = normalizeRadioList(body)
      const ids = songs.map((song) => song?.id).filter(Boolean)
      const list = ids.length ? (await musicDetailApi.getList(ids, 0, true)).list : []
      log.info('[网易私人FM][加载成功]', {
        durationMs: Date.now() - startedAt,
        rawCount: songs.length,
        convertedCount: list.length,
        missingCoverCount: list.filter((item) => !(item?.meta?.picUrl || item?.img)).length,
      })
      return list
    } catch (error) {
      log.error('[网易私人FM][加载失败]', {
        durationMs: Date.now() - startedAt,
        error: error instanceof Error ? error.stack || error.message : String(error),
      })
      throw error
    }
  },

  async getNewAlbums(limit = 30, offset = 0, area = 'ALL') {
    const startedAt = Date.now()
    log.info('[网易最新专辑][开始加载]', { limit, offset, area })
    try {
      const body = await request('/album/new', { limit, offset, total: true, area })
      const list = Array.isArray(body?.albums) ? body.albums : []
      log.info('[网易最新专辑][加载成功]', {
        durationMs: Date.now() - startedAt,
        listCount: list.length,
        total: body?.total ?? 0,
      })
      return { list, total: body?.total || 0 }
    } catch (error) {
      log.error('[网易最新专辑][加载失败]', {
        durationMs: Date.now() - startedAt,
        limit,
        offset,
        area,
        error: error instanceof Error ? error.stack || error.message : String(error),
      })
      throw error
    }
  },

  async getCloudSongs(limit = 100, offset = 0) {
    log.info('[网易云盘][开始请求列表]', { limit, offset })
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
      const recordById = new Map(
        records.map((record) => [String(record?.songId ?? record?.simpleSong?.id), record])
      )
      const result = list.map((musicInfo) => {
        const record = recordById.get(String(musicInfo.meta.songId))
        const cloudSongId = record?.songId ?? musicInfo.meta.songId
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
      log.info('[网易云盘][列表加载成功]', {
        durationMs: Date.now() - startedAt,
        recordCount: records.length,
        simpleSongCount: songs.length,
        convertedCount: result.length,
      })
      return result
    } catch (error) {
      log.error('[网易云盘][列表加载失败]', {
        durationMs: Date.now() - startedAt,
        limit,
        offset,
        error: error instanceof Error ? error.stack || error.message : String(error),
      })
      throw error
    }
  },

  async getCloudMusicUrl(id) {
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) throw new Error('未设置网易云 Cookie')
    const eapiPath = '/api/cloud/dowonload'
    const { body, statusCode } = await httpFetch(
      'https://interface3.music.163.com/eapi/cloud/dowonload',
      {
        method: 'post',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Mobile Safari/537.36',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: eapi(eapiPath, { songId: String(id) }),
      }
    ).promise
    const url = readCloudUrl(body)
    if (statusCode !== 200 || !url) throw new Error(body?.message || '获取云盘播放链接失败')
    return url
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
      log.info('[网易云盘上传][文件命中服务器去重，执行导入]')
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
      log.info('[网易云盘上传][LBS请求开始]', { bucket })
      const lbsResponse = await httpFetch(
        `https://wanproxy.127.net/lbs?version=1.0&bucketname=${bucket}`
      ).promise
      const lbs = lbsResponse.body
      const uploadUrl = lbs?.upload?.[0]
      log.info('[网易云盘上传][LBS请求响应]', {
        statusCode: lbsResponse.statusCode,
        hasUploadUrl: Boolean(uploadUrl),
      })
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
      log.info('[网易云盘上传][NOS响应]', {
        statusCode: uploadStatus,
        body: uploadBody.slice(0, 500),
      })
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
        log.info('[网易云盘上传][歌曲匹配成功]', { cloudSongId, catalogSongId })
      } catch (error) {
        log.warn('[网易云盘上传][歌曲匹配失败，不影响导入结果]', {
          cloudSongId,
          catalogSongId,
          error: getErrorMessage(error),
        })
      }
    } else {
      log.info('[网易云盘上传][歌曲匹配跳过]', {
        cloudSongId,
        catalogSongId,
        reason:
          String(cloudSongId) === String(catalogSongId)
            ? '导入结果已关联目标曲库歌曲'
            : '缺少有效匹配参数',
      })
    }
    log.info('[网易云盘上传][处理完成]', { resultType, cloudSongId, catalogSongId, size })
    return { ...published, resultType, cloudSongId, catalogSongId, size }
  },
}
