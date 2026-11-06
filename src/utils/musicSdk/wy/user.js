import { httpFetch } from '../../request'
import { weapi, eapi } from './utils/crypto'
import { buildEapiHeader, forceOsxCookie } from './utils'
import { getWyUidCache, saveWyUidCache } from '@/utils/data'
import { toMD5 } from '@/utils/tools'
import { log } from '@/utils/log'
import { requestWyRenewal } from '@/utils/wyRenewal'
import settingState from '@/store/setting/state'
import { setWyVipType } from '@/store/user/action'
import { extractAccountInfo } from '@/utils/accountInfo'

let lastTokenRefreshAt = 0
let wyLastAttemptAt = 0
let refreshTimer = null
let lastRefreshCookie = ''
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
    if (statusCode !== 200) {
      throw new Error(`网易账号接口请求失败（HTTP ${statusCode}），请稍后重试`)
    }
    if (!body?.account) {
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
    void this.refreshLoginToken(cookie)
    return {
      name: info.name || '网易云音乐用户',
      avatar: info.avatar,
      userId: info.userId || String(body.account.id),
    }
  },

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
        log.error(
          `ACCOUNT cookie_refresh_failed platform=wy stage=refresh reason=unknown code=${result.code ?? 'unknown'}`
        )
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
        console.error(
          'WY_USER event=get_uid_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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
      /*
        The playlist list feeds the "mine" page song counts. Normalize here so the contract is
        fixed regardless of which count field the upstream response actually carries; without an
        explicit map the value is simply absent and the row renders without a count.
      */
      const list = Array.isArray(body.playlist) ? body.playlist : []
      // First positive candidate wins: `??` would stop at a present-but-zero field and lose the
      // real count behind it, which is exactly the case this fallback has to survive.
      const pickCount = (p) => {
        for (const key of ['trackCount', 'songCount', 'song_count', 'music_num', 'count']) {
          const value = Number(p?.[key])
          if (Number.isFinite(value) && value > 0) return value
        }
        return 0
      }
      const mapped = list.map((p) => ({
        ...p,
        id: p.id,
        userId: p.userId ?? p.creator?.userId,
        name: p.name ?? '',
        coverImgUrl: p.coverImgUrl ?? p.picUrl ?? '',
        trackCount: pickCount(p),
        subscribed: p.subscribed,
      }))
      if (mapped.length && mapped.every((p) => p.trackCount === 0)) {
        console.warn(
          `[PLATFORM] wy playlist_count_missing rows=${mapped.length} keys=${Object.keys(list[0] ?? {}).join(',')}`
        )
      }
      return mapped
    } catch (error) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUserPlaylists(uid, cookie, retryNum + 1)
      } else {
        console.error(
          'WY_USER event=get_playlist_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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
        console.error(
          'WY_USER event=create_playlist_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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
        console.error(
          'WY_USER event=delete_playlist_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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
        console.error(
          'WY_USER event=update_playlist_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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
      console.error(
        `WY_USER event=song_action_failed attempt=${retryNum + 1} max=${maxRetries} error=`,
        error instanceof Error ? error.message : error
      )
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.manipulatePlaylistTracks(op, pid, tracks, retryNum + 1)
      } else {
        console.error(
          'WY_USER event=song_action_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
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

    const rawCookie = settingState.setting['common.wy_cookie']
    if (!rawCookie) return Promise.reject(new Error('未设置Cookie'))

    const cookie = forceOsxCookie(rawCookie)
    const header = buildEapiHeader(cookie)
    const sourceIdStr = String(sourceId)
    const postLogs = (logs) =>
      httpFetch('https://clientlog.music.163.com/eapi/feedback/weblog', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: eapi('/api/feedback/weblog', {
          logs: JSON.stringify(logs),
          header,
        }),
      }).promise

    try {
      const startplay = await postLogs([
        {
          action: 'startplay',
          json: {
            id: songId,
            type: 'song',
            mainsite: '1',
            mainsiteWeb: '1',
            content: `id=${sourceIdStr}`,
          },
        },
      ])
      if (startplay.statusCode !== 200 || startplay.body?.code !== 200) {
        throw new Error((startplay.body && startplay.body.message) || '歌曲打点失败(startplay)')
      }

      const play = await postLogs([
        {
          action: 'play',
          json: {
            download: 0,
            end: 'playend',
            id: songId,
            sourceId: sourceIdStr,
            time: Math.floor(duration),
            type: 'song',
            wifi: 0,
            source: 'list',
            mainsite: '1',
            mainsiteWeb: '1',
            content: `id=${sourceIdStr}`,
          },
        },
      ])
      if (play.statusCode !== 200 || play.body?.code !== 200) {
        throw new Error((play.body && play.body.message) || '歌曲打点失败(play)')
      }

      return play.body
    } catch (error) {
      console.error(
        `WY_USER event=scrobble_failed attempt=${retryNum + 1} max=${maxRetries} error=`,
        error instanceof Error ? error.message : error
      )
      if (retryNum < maxRetries - 1) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.scrobble(songId, sourceId, duration, retryNum + 1)
      } else {
        console.error(
          'WY_USER event=scrobble_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
        throw error
      }
    }
  },
}
