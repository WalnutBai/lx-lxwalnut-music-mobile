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
  console.log('[TX-QRC] getLyric 开始, songId=', songId, 'typeof=', typeof songId)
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
      console.log('[TX-QRC] 签名成功, sign 前20=', String(sign).slice(0, 20))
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
      console.log('[TX-QRC] HTTP 返回 body.code=', body?.code, 'req.code=', body?.req?.code, '有data=', !!(body?.req?.data), '有lyric=', !!(body?.req?.data?.lyric))
      if (!body || body.code !== 0 || body.req?.code !== 0) {
        console.log('[TX-QRC] ❌ 请求码异常, body=', JSON.stringify(body).slice(0, 300))
        return Promise.reject(new Error('Get lyric failed'))
      }
      const data = body.req.data
      if (!data || !data.lyric) {
        console.log('[TX-QRC] ❌ 无 lyric 字段, data.keys=', data ? Object.keys(data) : 'null')
        return Promise.reject(new Error('Get lyric failed'))
      }

      const l = data.lyric
      // 纯音乐返回的未加密短歌词（以 zlib 头 789C 开头）不受支持
      if (l.startsWith('789C') && l.length < 200) {
        console.log('[TX-QRC] ⚠️ 纯音乐短歌词(未加密)不受支持, lyric 前40=', l.slice(0, 40))
        return Promise.reject(new Error('纯音乐短歌词不受支持'))
      }

      const dl = qrcDecrypt(l)
      const dt = data.trans ? qrcDecrypt(data.trans) : ''
      const dr = data.roma ? qrcDecrypt(data.roma) : ''
      console.log('[TX-QRC] 解密完成: 主歌词长度=', dl.length, '翻译长度=', dt.length, '罗马音长度=', dr.length)
      console.log('[TX-QRC] 主歌词明文前80=', dl.slice(0, 80))

      const parsed = parse(dl, dt, dr)
      console.log('[TX-QRC] 解析完成: lyric长度=', parsed.lyric.length, 'lxlyric(逐字)长度=', parsed.chase.length)
      console.log('[TX-QRC] lxlyric 前80=', parsed.chase.slice(0, 80))
      return {
        lyric: parsed.lyric,
        tlyric: parsed.trans || '',
        rlyric: parsed.roma || '',
        lxlyric: parsed.chase || '',
      }
    })
    .catch((err) => {
      console.log('[TX-QRC] ❌ 整体请求/解密失败:', err?.message)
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
