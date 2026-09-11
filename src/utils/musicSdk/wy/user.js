import { httpFetch } from '../../request'
import { weapi } from './utils/crypto'
import { getWyUidCache, saveWyUidCache } from '@/utils/data'
import { toast, toMD5 } from '@/utils/tools'
import { log } from '@/utils/log'
import RNFetchBlob from 'rn-fetch-blob'
import forge from 'node-forge'
import settingState from '@/store/setting/state'
import { setWyVipType } from '@/store/user/action'
import { extractAccountInfo } from '@/utils/accountInfo'

// 网易登录票据续期节流：距上次续期不足 1 小时则跳过（票据半天就失效，续得勤一点才稳）
let lastTokenRefreshAt = 0
let wyLastAttemptAt = 0
let refreshTimer = null
let lastRefreshCookie = ''

const randHex = (len) =>
  Array.from({ length: len }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')

// eapi 通道（官方 App 同款加密）必需：密钥 + 稳定的设备环境
const EAPI_KEY = 'e82ckenh8dichen8'
const WY_DEVICE_ID = randHex(32)
const NMTID = `00O${randHex(38)}`

// 从 Set-Cookie 文本提取票据字段合并回 cookie 字符串（续期会轮换 MUSIC_U / __csrf）
const WY_SYNC_FIELDS = ['MUSIC_U', '__csrf', 'MUSIC_R_T', 'MUSIC_A_T', 'MUSIC_R_U']
const mergeWySetCookie = (cookie, setCookie) => {
  if (!setCookie) return cookie
  let merged = cookie
  let changed = false
  for (const name of WY_SYNC_FIELDS) {
    const m = setCookie.match(new RegExp(`(?:^|[;,.\\s])${name}=([^;,\\s]+)`))
    if (!m || !m[1]) continue
    const value = m[1]
    const fieldRe = new RegExp(`(?:^|;)\\s*${name}=[^;]*`)
    const oldMatch = merged.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))
    if (oldMatch && oldMatch[1] === value) continue
    if (oldMatch) {
      merged = merged.replace(fieldRe, `${name}=${value}`)
    } else {
      merged = `${merged}; ${name}=${value}`
    }
    changed = true
  }
  return changed ? merged : cookie
}

export default {
  async getUserInfo(cookie) {
    if (!cookie) throw new Error('Cookie is required to get user info')
    const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
    const { body, statusCode } = await httpFetch('https://music.163.com/weapi/nuser/account/get', {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({ csrf_token: csrfToken || '' }),
    }).promise
    // 区分「凭证真的失效」与「网络/服务异常」。
    // 原来只要 statusCode/code 非 200 或没有 account 就一律抛「登录已过期或Cookie无效」，
    // 而 core/platformAccount.ts 的 isExpiredError 会按「过期/无效」字样判定状态，
    // 于是限流、风控、服务端抖动都会被账号卡显示成「已过期」，让人误以为 CK 坏了。
    if (statusCode !== 200) {
      throw new Error(`网易账号接口请求失败（HTTP ${statusCode}），请稍后重试`)
    }
    // 网易的约定：未登录或凭证失效时返回 code 200 但没有 account。
    if (!body?.account) {
      throw new Error('登录已过期或Cookie无效')
    }
    if (body?.code !== 200) {
      throw new Error(`网易账号接口返回异常（code=${body?.code}），请稍后重试`)
    }
    const info = extractAccountInfo(body)
    // 票据续期：网易的登录票据（含 remember=true 的短信登录）是短期设计，必须定期调用官方
    // 续期接口 /api/login/token/refresh 续命，否则约半天就失效（「网易手机登录半天就过期」的根因）。
    // 账号校验成功后顺带续期（启动时 checkPlatformAccount 会走到这里），节流由 refreshLoginToken 内部处理。
    void this.refreshLoginToken(cookie)
    return {
      name: info.name || '网易云音乐用户',
      avatar: info.avatar,
      userId: info.userId || String(body.account.id),
    }
  },

  /**
   * 续期网易登录票据（官方接口 /weapi/login/token/refresh，与 API/api-enhanced login_refresh 同构）。
   *
   * ⚠️ 实测要点（2026-09-11，真实 CK）：
   * 1. 必须用 weapi 加密 + Cookie 里带 os/appver/osver/channel/__remember_me 等环境字段
   *    （明文 /api/ 形式一律 code 400）；这些字段对齐 api-enhanced processCookieObject 的 pc profile。
   * 2. **续期会轮换 MUSIC_U**（并下发新 __csrf / MUSIC_R_T / MUSIC_A_T / MUSIC_R_U），
   *    必须用 RNFetchBlob 读 Set-Cookie 并把新票据写回存储，否则续完反而变无效 CK。
   * 3. 轮换后的新 CK 通过 wy-cookie-set 事件走统一持久化链路（与登录流程一致）。
   * 1 小时节流 + App 存活期间常驻定时器；失败仅记日志不影响调用方。
   */
  async refreshLoginToken(cookie, force = false) {
    if (!cookie) return { success: false, reason: 'no cookie' }
    const REFRESH_INTERVAL = 1 * 60 * 60 * 1000
    if (!force && Date.now() - lastTokenRefreshAt < REFRESH_INTERVAL) {
      return { success: true, skipped: true }
    }
    // 失败退避：10 分钟内失败过就不重复尝试，避免反复触发风控
    if (!force && Date.now() - wyLastAttemptAt < 10 * 60 * 1000) {
      return { success: false, skipped: true, reason: 'backoff (recent attempt failed)' }
    }
    wyLastAttemptAt = Date.now()
    try {
      lastRefreshCookie = cookie
      // ⚠️ 续期必须走 eapi 通道（官方 Android App 同款加密）：weapi 形式的请求内容即使完全正确，
      // 也会被网易在「发新凭证」这类敏感接口上按客户端指纹拦截（实测 PC 重放设备请求成功、设备直发 400/301）。
      // eapi 构造对齐 api-enhanced：AES-ECB(eapiKey) + md5 签名，header 字段放加密体内部，Cookie 用 header 键值对。
      const csrfToken = (cookie.match(/__csrf=([^;]+)/) || [])[1] || ''
      const uri = '/api/login/token/refresh'
      const header = {
        osver: '14',
        deviceId: WY_DEVICE_ID,
        os: 'android',
        appver: '8.20.20.231215173437',
        versioncode: '140',
        mobilename: '',
        buildver: String(Math.floor(Date.now() / 1000)),
        resolution: '1920x1080',
        __csrf: csrfToken,
        channel: 'netease',
        requestId: `${Date.now()}_${String(Math.floor(Math.random() * 1000)).padStart(4, '0')}`,
        MUSIC_U: (cookie.match(/MUSIC_U=([^;]+)/) || [])[1] || '',
        NMTID,
      }
      const data = { e_r: false, header }
      const payloadText = JSON.stringify(data)
      const message = `nobody${uri}use${payloadText}md5forencrypt`
      const digest = forge.md.md5.create().update(message).digest().toHex()
      const encrypted = `${uri}-36cd479b6b5-${payloadText}-36cd479b6b5-${digest}`
      const cipher = forge.cipher.createCipher('AES-ECB', forge.util.createBuffer(EAPI_KEY))
      cipher.start()
      cipher.update(forge.util.createBuffer(encrypted))
      cipher.finish()
      const params = forge.util.bytesToHex(cipher.output)
      const requestBody = `params=${encodeURIComponent(params)}`
      const requestHeaders = {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 16_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.2 Mobile/15E148 Safari/604.1',
        Cookie: Object.keys(header)
          .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(header[k])}`)
          .join('; '),
      }
      // 诊断日志：请求全量（URL/头/Cookie/密文参数），失败时能完整还原现场，不做任何截断
      log.info(
        '[登录][网易]票据续期请求',
        JSON.stringify({
          url: 'https://interface.music.163.com/eapi/login/token/refresh',
          headers: requestHeaders,
          bodyLength: requestBody.length,
          payloadParamsLength: params.length,
        })
      )
      const resp = await RNFetchBlob.config({ timeout: 20000 }).fetch(
        'POST',
        'https://interface.music.163.com/eapi/login/token/refresh',
        requestHeaders,
        requestBody
      )
      const info = resp.info()
      const headers = info.headers || {}
      const setCookieKey = Object.keys(headers).find((k) => k.toLowerCase() === 'set-cookie')
      const setCookie = setCookieKey ? headers[setCookieKey] : ''
      const text = await resp.text()
      let body = {}
      try {
        body = JSON.parse(text)
      } catch {
        /* 响应体非 JSON 时忽略，以 code 判断 */
      }
      const code = body?.code
      log.info('[登录][网易]票据续期', {
        statusCode: info.status,
        responseHeaders: JSON.stringify(headers),
        response: JSON.stringify(body),
        rawBodyText: text,
      })

      if (info.status !== 200 || code !== 200) {
        // 失败时输出完整现场：发出的请求 + 收到的全部响应（含响应头），不猜测原因，供直接定位
        log.error('[登录][网易]票据续期失败（完整现场）', {
          request: {
            url: 'https://interface.music.163.com/eapi/login/token/refresh',
            headers: requestHeaders,
            bodyLength: requestBody.length,
          },
          response: {
            statusCode: info.status,
            headers: JSON.stringify(headers),
            setCookie,
            rawBodyText: text,
            parsedCode: code,
          },
        })
        return { success: false }
      }

      lastTokenRefreshAt = Date.now()
      // App 存活期间保持每小时自动续期（不依赖重启触发）
      if (!refreshTimer) {
        refreshTimer = setInterval(() => {
          if (lastRefreshCookie) void this.refreshLoginToken(lastRefreshCookie)
        }, REFRESH_INTERVAL)
      }

      // 续期会轮换票据：提取 Set-Cookie 里的新字段合并回本地 CK，并走统一持久化事件
      const newCookie = mergeWySetCookie(cookie, setCookie)
      if (newCookie && newCookie !== cookie) {
        const oldMu = (cookie.match(/MUSIC_U=([^;]+)/) || [])[1] || ''
        const newMu = (newCookie.match(/MUSIC_U=([^;]+)/) || [])[1] || ''
        log.warn('[登录][网易]票据已轮换，更新本地 CK', {
          musicURotated: oldMu !== newMu,
          cookieLength: newCookie.length,
        })
        lastRefreshCookie = newCookie
        global.app_event.emit('wy-cookie-set', newCookie)
      }
      return { success: true }
    } catch (error) {
      log.error('[登录][网易]票据续期异常', error instanceof Error ? error.message : String(error))
      return { success: false }
    }
  },

  async getUid(cookie, retryNum = 0) {
    if (!cookie) throw new Error('Cookie is required to get UID')
    const maxRetries = 3
    const retryDelay = 200
    // 凭证失效属于确定性失败：重试没有意义，且会连弹多次提示。用它跳出重试。
    let authFailed = false

    try {
      const hashedCookie = toMD5(cookie)
      const cachedData = await getWyUidCache(hashedCookie)
      if (cachedData) {
        setWyVipType(cachedData.vipType)
        return cachedData.uid
      }

      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const request = httpFetch('https://music.163.com/weapi/nuser/account/get', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi({
          csrf_token: csrfToken || '',
        }),
      })
      const { body, statusCode } = await request.promise

      // 网易的约定：HTTP/code 都正常但没有 account，就是凭证失效（不再重试）。
      if (statusCode === 200 && body?.code === 200 && !body?.account) {
        authFailed = true
        toast('登录已过期或Cookie无效', 'long')
        throw new Error('登录已过期或Cookie无效')
      }
      if (statusCode !== 200 || body?.code !== 200) {
        throw new Error(`网易账号接口返回异常（HTTP ${statusCode} / code=${body?.code}）`)
      }

      const uid = body.account.id
      setWyVipType(body.account.vipType)
      await saveWyUidCache(hashedCookie, String(uid), body.account.vipType)
      return uid
    } catch (error) {
      if (authFailed) throw error
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUid(cookie, retryNum + 1)
      } else {
        console.error('获取UID失败 (重试次数已达上限)', error)
        throw error
      }
    }
  },

  async likeSong(songId, like, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) return Promise.reject(new Error('未设置Cookie'))

    const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
    const data = {
      trackId: songId,
      like,
      time: 3,
      alg: 'itembased',
      csrf_token: csrfToken || '',
    }

    const requestObj = httpFetch('https://music.163.com/weapi/song/like', {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi(data),
    })

    try {
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200 || body.code !== 200) {
        throw new Error((body && body.message) || '操作失败，可能是Cookie已失效，请重新登录')
      }
      return body
    } catch (error) {
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.likeSong(songId, like, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async getLikedSongList(uid, cookie, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200

    try {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const request = httpFetch('https://music.163.com/weapi/song/like/get', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi({
          uid: String(uid),
          csrf_token: csrfToken || '',
        }),
      })
      const { body, statusCode } = await request.promise
      if (statusCode !== 200 || body.code !== 200) throw new Error('获取喜欢列表歌曲失败')
      return body.ids || []
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getLikedSongList(uid, cookie, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async getUserPlaylists(uid, cookie, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const requestObj = httpFetch('https://music.163.com/weapi/user/playlist', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: `https://music.163.com/user/home?id=${uid}`,
          cookie,
        },
        form: weapi({
          uid,
          limit: 1000,
          offset: 0,
          includeVideo: true,
          csrf_token: csrfToken || '',
        }),
      })
      const { body } = await requestObj.promise
      if (body.code !== 200) throw new Error('获取用户歌单失败')
      return body.playlist
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUserPlaylists(uid, cookie, retryNum + 1)
      } else {
        console.error('获取用户歌单失败 (重试次数已达上限)', error)
        throw error
      }
    }
  },

  async createPlaylist(name, privacy = '10', retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const data = {
        name,
        privacy,
        type: 'NORMAL',
      }
      const cookie = settingState.setting['common.wy_cookie']
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const { body } = await httpFetch('https://music.163.com/weapi/playlist/create', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi({ ...data, csrf_token: csrfToken || '' }),
      }).promise
      if (body.code !== 200) throw new Error(body.message || '创建歌单失败')
      return body.playlist
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.createPlaylist(name, privacy, retryNum + 1)
      } else {
        console.error('创建歌单失败 (重试次数已达上限)', error)
        throw error
      }
    }
  },

  async deletePlaylist(id, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const data = {
        ids: '[' + id + ']',
      }
      const cookie = settingState.setting['common.wy_cookie']
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const { body } = await httpFetch('https://music.163.com/weapi/playlist/remove', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi({ ...data, csrf_token: csrfToken || '' }),
      }).promise
      if (body.code !== 200) throw new Error(body.message || '删除歌单失败')
      return body
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.deletePlaylist(id, retryNum + 1)
      } else {
        console.error('删除歌单失败 (重试次数已达上限)', error)
        throw error
      }
    }
  },

  async updatePlaylist(id, name, desc = '', retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const data = {
        '/api/playlist/desc/update': `{"id":${id},"desc":"${desc}"}`,
        '/api/playlist/update/name': `{"id":${id},"name":"${name}"}`,
      }
      const cookie = settingState.setting['common.wy_cookie']
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const { body } = await httpFetch('https://music.163.com/weapi/batch', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi({ ...data, csrf_token: csrfToken || '' }),
      }).promise
      if (body.code !== 200) throw new Error(body.message || '编辑歌单失败')
      return body
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.updatePlaylist(id, name, desc, retryNum + 1)
      } else {
        console.error('编辑歌单失败 (重试次数已达上限)', error)
        throw error
      }
    }
  },

  async manipulatePlaylistTracks(op, pid, tracks, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200

    const trackIds = Array.isArray(tracks) ? tracks.map(String) : [String(tracks)]
    const data = {
      op, // 'add' or 'del'
      pid,
      trackIds: JSON.stringify(trackIds),
      imme: 'true',
    }
    const cookie = settingState.setting['common.wy_cookie']

    const doRequest = (requestData) => {
      return httpFetch('https://music.163.com/weapi/playlist/manipulate/tracks', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi(requestData),
      }).promise
    }

    try {
      const { body } = await doRequest(data).catch((error) => {
        if (error.body && error.body.code === 512) {
          const doubleTrackIdsData = {
            ...data,
            trackIds: JSON.stringify([...trackIds, ...trackIds]),
          }
          return doRequest(doubleTrackIdsData)
        }
        throw error
      })

      if (body.code !== 200 && body.code !== 201) throw new Error(body.message || '操作失败')
      return body
    } catch (error) {
      console.error(`歌曲操作失败 (尝试 ${retryNum + 1}/${maxRetries}):`, error)
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.manipulatePlaylistTracks(op, pid, tracks, retryNum + 1)
      } else {
        console.error('歌曲操作失败 (已达最大重试次数)', error)
        throw error
      }
    }
  },

  /**
   * Get followed artist list
   * @param {number} limit
   * @param {number} offset
   */
  async getSublist(limit = 100, offset = 0, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const requestObj = httpFetch('https://music.163.com/weapi/artist/sublist', {
        method: 'post',
        form: weapi({
          limit,
          offset,
          total: true,
        }),
      })
      const { body } = await requestObj.promise
      if (body.code !== 200) throw new Error('获取关注歌手列表失败')
      return body.data
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getSublist(limit, offset, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async getSubAlbumList(limit = 100, offset = 0, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const requestObj = httpFetch('https://music.163.com/weapi/album/sublist', {
        method: 'post',
        form: weapi({
          limit,
          offset,
          total: true,
        }),
      })
      const { body } = await requestObj.promise
      if (body.code !== 200) throw new Error('获取收藏专辑列表失败')
      return body.data
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getSubAlbumList(limit, offset, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  /**
   * Get all followed artists (auto-pagination)
   */
  async getAllSublist() {
    let allArtists = []
    let offset = 0
    const limit = 100
    while (true) {
      const artists = await this.getSublist(limit, offset)
      allArtists = allArtists.concat(artists)
      if (artists.length < limit) break
      offset += limit
    }
    return allArtists
  },

  /**
   * Get all collected albums (auto-pagination)
   */
  async getAllSubAlbumList() {
    let allAlbums = []
    let offset = 0
    const limit = 100
    while (true) {
      const albums = await this.getSubAlbumList(limit, offset)
      allAlbums = allAlbums.concat(albums)
      if (albums.length < limit) break
      offset += limit
    }
    return allAlbums
  },

  /**
   * Follow/unfollow an artist
   * @param {string} id Artist ID
   * @param {boolean} isFollow true to follow, false to unfollow
   */
  async followSinger(id, isFollow, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) return Promise.reject(new Error('未设置Cookie'))

    const action = isFollow ? 'sub' : 'unsub'
    const requestObj = httpFetch(`https://music.163.com/weapi/artist/${action}`, {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({
        artistId: id,
        artistIds: `['${id}']`,
      }),
    })

    try {
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200 || body.code !== 200) {
        throw new Error((body && body.message) || '操作失败，可能是Cookie已失效，请重新登录')
      }
      return body
    } catch (error) {
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.followSinger(id, isFollow, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async subAlbum(id, isSub, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) return Promise.reject(new Error('未设置Cookie'))

    const action = isSub ? 'sub' : 'unsub'
    const requestObj = httpFetch(`https://music.163.com/weapi/album/${action}`, {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({
        id,
      }),
    })

    try {
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200 || body.code !== 200) {
        throw new Error((body && body.message) || '操作失败，可能是Cookie已失效，请重新登录')
      }
      return body
    } catch (error) {
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.subAlbum(id, isSub, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async subPlaylist(id, isSub, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) return Promise.reject(new Error('未设置Cookie'))

    const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
    const action = isSub ? 'subscribe' : 'unsubscribe'
    const requestObj = httpFetch(`https://music.163.com/weapi/playlist/${action}`, {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({
        id,
        csrf_token: csrfToken || '',
      }),
    })

    try {
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200 || body.code !== 200) {
        throw new Error((body && body.message) || '操作失败，可能是Cookie已失效，请重新登录')
      }
      return body
    } catch (error) {
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.subPlaylist(id, isSub, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async scrobble(songId, sourceId, duration, retryNum = 0) {
    const maxRetries = 3
    const retryDelay = 500

    const cookie = settingState.setting['common.wy_cookie']
    if (!cookie) return Promise.reject(new Error('未设置Cookie'))
    const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
    const payload = {
      logs: JSON.stringify([
        {
          action: 'play',
          json: {
            id: songId,
            download: 0,
            type: 'song',
            sourceId: String(sourceId),
            time: Math.floor(duration),
            end: 'playend',
            wifi: 0,
          },
        },
      ]),
    }

    const requestObj = httpFetch('https://music.163.com/weapi/feedback/weblog', {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({
        ...payload,
        csrf_token: csrfToken || '',
      }),
    })

    try {
      const { body, statusCode } = await requestObj.promise
      if (statusCode !== 200 || body.code !== 200) {
        throw new Error((body && body.message) || '歌曲打点失败')
      }
      console.log('歌曲打点成功:', songId)
      return body
    } catch (error) {
      console.error(`歌曲打点失败 (尝试 ${retryNum + 1}/${maxRetries}):`, error)
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.scrobble(songId, sourceId, duration, retryNum + 1)
      } else {
        console.error('歌曲打点失败 (已达最大重试次数)', error)
        throw error
      }
    }
  },
}
