import { httpFetch } from '../../request'
import { weapi } from './utils/crypto'
import musicDetailApi from './musicDetail'
import settingState from '@/store/setting/state'
import RNFetchBlob from 'rn-fetch-blob'

const request = async (url, data = {}) => {
  const cookie = settingState.setting['common.wy_cookie']
  if (!cookie) throw new Error('未设置网易云 Cookie')
  const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
  const { body, statusCode } = await httpFetch(`https://music.163.com/weapi${url}`, {
    method: 'post',
    headers: {
      origin: 'https://music.163.com',
      Referer: 'https://music.163.com',
      cookie,
    },
    form: weapi({ ...data, csrf_token: csrfToken || '' }),
  }).promise
  if (statusCode !== 200 || body.code !== 200) throw new Error(body.message || '网易云请求失败')
  return body
}

const normalizeRadioList = (body) => body.djRadios || body.data || body.result || []

export default {
  async getPersonalFm() {
    const body = await request('/v1/radio/get')
    return musicDetailApi.filterList({ songs: body.data || [], privileges: [] })
  },

  async getNewAlbums(limit = 30, offset = 0, area = 'ALL') {
    const body = await request('/album/new', { limit, offset, total: true, area })
    return { list: body.albums || [], total: body.total || 0 }
  },

  async getCloudSongs(limit = 100, offset = 0) {
    return request('/v1/cloud/get', { limit, offset })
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

  async uploadCloudFile(path, filename, size, md5) {
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) throw new Error('未设置网易云 Cookie')
    const ext = filename.includes('.') ? filename.split('.').pop() : 'mp3'
    const check = await request('/cloud/upload/check', {
      bitrate: '999000', ext: '', length: size, md5, songId: '0', version: 1,
    })
    const token = await request('/nos/token/alloc', {
      bucket: '', ext, filename, local: false, nos_product: 3, type: 'audio', md5,
    })
    const result = token.result || {}
    if (!result.resourceId) throw new Error('获取云盘上传 token 失败')
    if (check.needUpload) {
      const bucket = 'jd-musicrep-privatecloud-audio-public'
      const uploadToken = await request('/nos/token/alloc', {
        bucket, ext, filename, local: false, nos_product: 3, type: 'audio', md5,
      })
      const uploadResult = uploadToken.result || {}
      if (!uploadResult.objectKey || !uploadResult.token) throw new Error('获取文件上传 token 失败')
      const lbsResponse = await httpFetch(`https://wanproxy.127.net/lbs?version=1.0&bucketname=${bucket}`).promise
      const lbs = lbsResponse.body
      const uploadUrl = lbs?.upload?.[0]
      if (!uploadUrl) throw new Error('获取上传服务器地址失败')
      await RNFetchBlob.fetch(
        'POST',
        `${uploadUrl}/${bucket}/${uploadResult.objectKey.replace(/\//g, '%2F')}?offset=0&complete=true&version=1.0`,
        {
          'x-nos-token': uploadResult.token,
          'Content-MD5': md5,
          'Content-Type': 'audio/mpeg',
          'Content-Length': String(size),
        },
        RNFetchBlob.wrap(path),
      )
    }
    const song = filename.replace(/\.[^.]+$/, '')
    const info = await request('/upload/cloud/info/v2', {
      md5, songid: check.songId || result.resourceId, filename, song,
      album: '未知专辑', artist: '未知艺术家', bitrate: '999000', resourceId: result.resourceId,
    })
    if (info.code !== 200 || !info.songId) throw new Error(info.message || '提交云盘信息失败')
    return request('/cloud/pub/v2', { songid: info.songId })
  },
}
