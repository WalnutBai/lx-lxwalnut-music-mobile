/**
 * 汽水音乐播放链接
 *
 * 汽水音频是加密的，必须先下载 + 原生解密成 file:// 的 .m4a 再交给播放器。
 */

import { getQsPlayInfo, downloadAndDecrypt } from './util'

const getMusicUrl = (songInfo, type) => {
  const p = (async () => {
    const { url, playAuth } = await getQsPlayInfo(songInfo.songmid, type)
    const fileUrl = await downloadAndDecrypt(url, playAuth, songInfo.songmid)
    return { type: type || '320k', url: fileUrl }
  })()

  return { promise: p, cancelHttp: () => {} }
}

export default { getMusicUrl }
