/**
 * 汽水音乐播放链接
 *
 * 汽水音频是加密的，必须先下载 + 原生解密成 file:// 的 .m4a 再交给播放器。
 */

import { getQsPlayInfo, downloadAndDecrypt } from './util'

const QUALITY_MAP = {
  medium: '128k',
  standard: '128k',
  higher: '320k',
  highest: '320k',
  hi_res: 'hires',
  spatial: 'atmos',
}

const getMusicUrl = (songInfo, type) => {
  const p = (async () => {
    const { url, playAuth, quality, duration } = await getQsPlayInfo(songInfo.songmid, type)
    const actualQuality = QUALITY_MAP[String(quality).toLowerCase()]
    if (!playAuth) {
      console.log('QS_MUSIC_URL event=plain_resource action=http_direct_play', url)
      return {
        type: actualQuality || type || '320k',
        url,
        duration,
        isQualityFallback: !actualQuality,
      }
    }
    const fileUrl = await downloadAndDecrypt(url, playAuth, songInfo.songmid)
    return {
      type: actualQuality || type || '320k',
      url: fileUrl,
      duration,
      isQualityFallback: !actualQuality,
    }
  })()

  return { promise: p, cancelHttp: () => {} }
}

export default { getMusicUrl }
