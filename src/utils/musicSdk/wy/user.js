import { httpFetch } from '../../request'
import { weapi } from './utils/crypto'
import { getWyUidCache, saveWyUidCache } from '@/utils/data'
import { toMD5 } from '@/utils/tools'
import { log } from '@/utils/log'
import { requestWyRenewal } from '@/utils/wyRenewal'
import settingState from '@/store/setting/state'
import { setWyVipType } from '@/store/user/action'
import { extractAccountInfo } from '@/utils/accountInfo'

// 网易登录票据续期节流：距上次续期不足 1 小时则跳过（票据半天就失效，续得勤一点才稳）
let lastTokenRefreshAt = 0
let wyLastAttemptAt = 0
let refreshTimer = null
let lastRefreshCookie = ''
// CK 过期自动续杯防抖：检测到凭证失效触发强制续杯后，10 分钟内不重复触发
let lastExpiryAutoRenewAt = 0

const randHex = (len) =>
  Array.from({ length: len }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')

const NMTID = `00O${randHex(38)}`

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
      // ⚠️ CK 过期自动续杯：检测到凭证失效立即强制触发续杯（不等 1 小时节流）。
      // 独立 10 分钟防抖：若 CK 已彻底失效（续杯救不回），避免每次校验都重试造成骚扰。
      const now = Date.now()
      if (now - lastExpiryAutoRenewAt > 10 * 60 * 1000) {
        lastExpiryAutoRenewAt = now
        void this.refreshLoginToken(cookie, true)
      }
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
    if (!force && Date.now() - wyLastAttemptAt < 10 * 60 * 1000) {
      return { success: false, skipped: true, reason: 'backoff (recent attempt failed)' }
    }
    wyLastAttemptAt = Date.now()
    try {
      lastRefreshCookie = cookie
      const csrfToken = (cookie.match(/__csrf=([^;]+)/) || [])[1] || ''
      const payload = weapi({ csrf_token: csrfToken })
      const body = `params=${encodeURIComponent(payload.params)}&encSecKey=${encodeURIComponent(payload.encSecKey)}`
      const result = await Promise.race([
        requestWyRenewal(cookie, body),
        new Promise((resolve) =>
          setTimeout(
            () => resolve({ code: -1, musicU: '', csrf: '', rawBody: 'renewal timeout' }),
            30000
          )
        ),
      ])
      if (result.code !== 200) {
        const reason = result.rawBody || `接口返回 code=${result.code ?? 'unknown'}`
        log.error(`ACCOUNT cookie_refresh_failed platform=wy stage=refresh reason=unknown code=${result.code ?? 'unknown'}`)
        return { success: false, reason }
      }

      lastTokenRefreshAt = Date.now()
      if (!refreshTimer) {
        refreshTimer = setInterval(() => {
          if (lastRefreshCookie) void this.refreshLoginToken(lastRefreshCookie)
        }, REFRESH_INTERVAL)
      }

      const newCookie = result.musicU
        ? `${cookie}; MUSIC_U=${result.musicU}${result.csrf ? `; __csrf=${result.csrf}` : ''}`
        : cookie
      if (result.musicU) {
        lastRefreshCookie = newCookie
        global.app_event.emit('wy-cookie-set', newCookie)
      }
      return { success: true }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error ?? 'unknown error')
      log.error('ACCOUNT cookie_refresh_failed platform=wy stage=refresh reason=unknown', reason)
      return { success: false, reason }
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
        console.error('WY_USER event=get_uid_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
        console.error('WY_USER event=get_playlist_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
        console.error('WY_USER event=create_playlist_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
        console.error('WY_USER event=delete_playlist_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
        console.error('WY_USER event=update_playlist_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
      console.error(`WY_USER event=song_action_failed attempt=${retryNum + 1} max=${maxRetries} error=`, error instanceof Error ? error.message : error)
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.manipulatePlaylistTracks(op, pid, tracks, retryNum + 1)
      } else {
        console.error('WY_USER event=song_action_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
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
      console.log('WY_USER event=scrobble_succeeded song_id=', songId)
      return body
    } catch (error) {
      console.error(`WY_USER event=scrobble_failed attempt=${retryNum + 1} max=${maxRetries} error=`, error instanceof Error ? error.message : error)
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.scrobble(songId, sourceId, duration, retryNum + 1)
      } else {
        console.error('WY_USER event=scrobble_failed reason=retry_exhausted error=', error instanceof Error ? error.message : error)
        throw error
      }
    }
  },
}
