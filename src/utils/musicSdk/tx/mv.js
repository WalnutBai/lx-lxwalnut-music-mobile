import { httpFetch } from '../../request'
import settingState from '@/store/setting/state'
import { zzcSign } from './utils/crypto'
import { log as errorLog } from '@/utils/log'

const TX_MUSIC_U_FCG = 'https://u.y.qq.com/cgi-bin/musics.fcg'

const fileTypeOfResolution = (resolution) => (resolution >= 1080 ? 30 : resolution >= 720 ? 20 : 10)

function getGuid() {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15)
}

export const getMvUrl = async (vid, resolution = 1080, retryNum = 0) => {
  if (retryNum > 2) return Promise.reject(new Error('try max num'))

  try {
    const cookie = settingState.setting['common.tx_cookie']
    if (!cookie) {
      return Promise.reject(new Error('未配置QQ Cookie'))
    }

    const payload = {
      comm: {
        ct: 24,
        cv: 1800,
      },
      req_0: {
        module: 'music.stream.MvUrlProxy',
        method: 'GetMvUrls',
        param: {
          vids: [vid],
          request_type: 10003,
          guid: getGuid(),
          videoformat: 1,
          format: 265,
          dolby: 1,
          use_new_domain: 1,
          use_ipv6: 1,
        },
      },
    }

    const sign = await zzcSign(JSON.stringify(payload))

    const requestObj = httpFetch(
      `${TX_MUSIC_U_FCG}?sign=${sign}`,
      {
        method: 'POST',
        headers: {
          'User-Agent': 'QQMusic 14090508(android 12)',
          Referer: 'https://y.qq.com/',
          Cookie: cookie,
        },
        body: payload,
      },
    )

    const { body, statusCode } = await requestObj.promise
    if (statusCode !== 200 || body.code !== 0 || body.req_0?.code !== 0) {
      return getMvUrl(vid, resolution, retryNum + 1)
    }

    const mvData = body.req_0?.data?.[vid]
    if (!mvData) return getMvUrl(vid, resolution, retryNum + 1)

    const available = (mvData.mp4 || []).filter(
      (item) => item.code === 0 && item.freeflow_url && item.freeflow_url.length > 0,
    )
    if (!available.length) {
      throw new Error('该MV暂无可用链接')
    }

    const targetFileType = fileTypeOfResolution(resolution)
    const picked =
      available
        .filter((item) => (item.filetype ?? 0) <= targetFileType)
        .sort((a, b) => (b.filetype ?? 0) - (a.filetype ?? 0))[0] ||
      available.sort((a, b) => (a.filetype ?? 0) - (b.filetype ?? 0))[0]

    const url = picked.freeflow_url.find((u) => u.startsWith('https')) || picked.freeflow_url[0]
    return { url, filetype: picked.filetype, resolution }
  } catch (err) {
    const message = err?.message ?? String(err)
    if (retryNum > 2 || message === '该MV暂无可用链接' || message === '未配置QQ Cookie') throw err
    errorLog.warn(`MV resolve_failed platform=tx mvId=${vid} res=${resolution} reason=${message}`)
    return getMvUrl(vid, resolution, retryNum + 1)
  }
}
