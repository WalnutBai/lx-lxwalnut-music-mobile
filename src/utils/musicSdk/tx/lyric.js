import { httpFetch } from '../../request'
import { zzcSign } from './utils/crypto'
import { getComm } from './utils/common'
import { qrcDecrypt } from './utils/qrcDes'
import { parse } from './utils/qrcParse'

const TX_MUSIC_U_FCG = 'https://u.y.qq.com/cgi-bin/musics.fcg'

// 纯手机端获取腾讯逐字歌词（QRC）：
// 1. 用伪造签名（zzcSign）请求官方 musics.fcg 接口（crypt:1 返回加密 QRC）
// 2. 拿回的 data.lyric/trans/roma 是 hex 密文，用设备端手写的非标准 TripleDES 解密
// 3. zlib 解压后用 ParseTools 解析成逐字歌词（lxlyric）
const fetchLyric = (songId) => {
  const payload = {
    comm: getComm(),
    req: {
      method: 'GetPlayLyricInfo',
      module: 'music.musichallSong.PlayLyricInfo',
      param: {
        format: 'json',
        crypt: 1,
        ct: 19,
        cv: 1873,
        interval: 0,
        lrc_t: 0,
        qrc: 1,
        qrc_t: 0,
        roma: 1,
        roma_t: 0,
        songID: songId,
        trans: 1,
        trans_t: 0,
        type: -1,
      },
    },
  }

  let innerCancel = () => {}
  const requestObj = { cancelHttp: () => innerCancel() }

  requestObj.promise = zzcSign(JSON.stringify(payload))
    .then((sign) => {
      const req = httpFetch(`${TX_MUSIC_U_FCG}?sign=${sign}`, {
        method: 'POST',
        headers: {
          'User-Agent': 'QQMusic 14090508(android 12)',
          Referer: 'https://y.qq.com/',
        },
        body: payload,
      })
      innerCancel = req.cancelHttp
      return req.promise
    })
    .then(({ body }) => {
      if (!body || body.code !== 0 || body.req?.code !== 0) {
        return Promise.reject(new Error('Get lyric failed'))
      }
      const data = body.req.data
      if (!data || !data.lyric) {
        return Promise.reject(new Error('Get lyric failed'))
      }

      const l = data.lyric
      // 纯音乐返回的未加密短歌词（以 zlib 头 789C 开头）不受支持
      if (l.startsWith('789C') && l.length < 200) {
        return Promise.reject(new Error('纯音乐短歌词不受支持'))
      }

      const dl = qrcDecrypt(l)
      const dt = data.trans ? qrcDecrypt(data.trans) : ''
      const dr = data.roma ? qrcDecrypt(data.roma) : ''

      const parsed = parse(dl, dt, dr)
      return {
        lyric: parsed.lyric,
        tlyric: parsed.trans || '',
        rlyric: parsed.roma || '',
        lxlyric: parsed.chase || '',
      }
    })
    .catch((err) => {
      throw err
    })

  return requestObj
}

export default {
  regexps: {
    matchLrc: /.+"lyric":"([\w=+/]*)".+/,
  },
  getLyric(songId) {
    return fetchLyric(songId)
  },
}
