import { httpFetch } from '../../../request'
import { eapi } from './crypto'

export const eapiRequest = (url, data) => {
  return httpFetch('https://interface.music.163.com/eapi/batch', {
    method: 'post',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
      origin: 'https://music.163.com',
      // cookie: '',
    },
    form: eapi(url, data),
  })
}

/** 从 cookie 字符串里取单个字段（等价上游 util/request.js 的 cookieToJson） */
export const readCookieField = (cookie, key) => {
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${key}=([^;]*)`))
  return match?.[1] ?? ''
}

/**
 * eapi 请求体里的 `header`（上游 util/request.js:393-406）。
 *
 * ⚠️ 除了 os/appver 这类设备字段，上游每个 eapi 请求都会带 `requestId`
 * （`${毫秒时间戳}_${4 位随机}`），漏掉会被服务端当成异常客户端，这里补齐。
 */
export const buildEapiHeader = (cookie) => {
  const header = {
    osver: readCookieField(cookie, 'osver') || '14',
    deviceId:
      readCookieField(cookie, 'deviceId') || readCookieField(cookie, 'sDeviceId') || `${Date.now()}`,
    os: readCookieField(cookie, 'os') || 'android',
    appver: readCookieField(cookie, 'appver') || '8.20.20.231215173437',
    versioncode: readCookieField(cookie, 'versioncode') || '140',
    mobilename: readCookieField(cookie, 'mobilename') || '',
    buildver: readCookieField(cookie, 'buildver') || String(Date.now()).slice(0, 10),
    resolution: readCookieField(cookie, 'resolution') || '1920x1080',
    __csrf: readCookieField(cookie, '__csrf') || readCookieField(cookie, '_csrf'),
    channel: readCookieField(cookie, 'channel') || 'xiaomi',
    requestId: `${Date.now()}_${String(Math.floor(Math.random() * 10000)).padStart(4, '0')}`,
  }
  const musicU = readCookieField(cookie, 'MUSIC_U')
  const musicA = readCookieField(cookie, 'MUSIC_A')
  if (musicU) header.MUSIC_U = musicU
  if (musicA) header.MUSIC_A = musicA
  return header
}

/**
 * 打卡类接口要求 cookie 里的 `os=osx`（上游 module/scrobble.js），否则只涨「听歌排行」，
 * 「最近播放」不记录。
 */
export const forceOsxCookie = (cookie) => {
  if (!cookie) return 'os=osx'
  return /(^|;\s*)os=/.test(cookie) ? cookie.replace(/os=[^;]+/g, 'os=osx') : `${cookie}; os=osx`
}
