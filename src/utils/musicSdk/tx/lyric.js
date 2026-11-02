import { httpFetch } from '../../request'
import { zzcSign } from './utils/crypto'
import { getComm } from './utils/common'
import { qrcDecrypt } from './utils/qrcDes'
import { parse } from './utils/qrcParse'

const TX_MUSIC_U_FCG = 'https://u.y.qq.com/cgi-bin/musics.fcg'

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
      const isShortEncrypted = l.startsWith('789C') && l.length < 200

      let dl = ''
      let dt = ''
      let dr = ''
      try {
        dl = qrcDecrypt(l)
        dt = data.trans ? qrcDecrypt(data.trans) : ''
        dr = data.roma ? qrcDecrypt(data.roma) : ''
      } catch (err) {
        if (!isShortEncrypted) throw err
        console.log(`[歌词] QQ 短歌词解密失败，按纯音乐处理 msg=${err?.message ?? err}`)
      }

      const pureMusicLyric = {
        lyric: '[00:00.000]纯音乐，请欣赏',
        tlyric: '',
        rlyric: '',
        lxlyric: '',
      }

      if (isShortEncrypted && !dl.trim()) {
        console.log('[歌词] QQ 纯音乐短歌词，使用占位歌词')
        return pureMusicLyric
      }

      let parsed
      try {
        parsed = parse(dl, dt, dr)
      } catch (err) {
        if (!isShortEncrypted) throw err
        console.log(`[歌词] QQ 短歌词解析失败，按纯音乐处理 msg=${err?.message ?? err}`)
        return pureMusicLyric
      }

      if (isShortEncrypted && !parsed.lyric) {
        console.log('[歌词] QQ 纯音乐短歌词解析为空，使用占位歌词')
        return pureMusicLyric
      }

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
