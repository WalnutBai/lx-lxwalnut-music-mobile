import {
  applyWyPlaylistSessionRotation,
  capturePlaylistAccount,
  isCurrentPlaylistAccount,
} from '@/core/platformPlaylistSession'
import { normalizeWyCookie, sanitizeCookie } from '@/utils/cookie'
import { httpFetch } from '../../request'
import { weapi, eapi } from './utils/crypto'
import { buildEapiHeader, forceOsxCookie, readCookieField } from './utils'
import { getWyUidCache, saveWyUidCache } from '@/utils/data'
import { toMD5 } from '@/utils/tools'
import { log } from '@/utils/log'
import { requestWyRenewal } from '@/utils/wyRenewal'
import settingState from '@/store/setting/state'
import { setWyVipType } from '@/store/user/action'
import { extractAccountInfo } from '@/utils/accountInfo'
import { fetchIsolatedProfile } from '../../request'

let lastTokenRefreshAt = 0
let wyLastAttemptAt = 0
let refreshTimer = null
let refreshing
let lastExpiryAutoRenewAt = 0

const randHex = (len) =>
  Array.from({ length: len }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')

const NMTID = `00O${randHex(38)}`

const getSessionCookie = (account) => {
  if (!isCurrentPlaylistAccount(account)) throw new Error('网易云账号已切换或退出')
  const { cookie } = capturePlaylistAccount('wy')
  if (!cookie) throw new Error('未设置Cookie')
  return cookie
}

const writeWithSession = async (account, send) => {
  const cookie = getSessionCookie(account)
  try {
    return await send(cookie)
  } finally {
    getSessionCookie(account)
  }
}

export default {
  async getUserInfo(cookie, isolated = false) {
    if (!cookie) throw new Error('Cookie is required to get user info')
    const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
    const url = 'https://music.163.com/weapi/nuser/account/get'
    const options = {
      method: 'post',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
        origin: 'https://music.163.com',
        Referer: 'https://music.163.com',
        cookie,
      },
      form: weapi({ csrf_token: csrfToken || '' }),
    }
    const { body, statusCode } = await (isolated
      ? fetchIsolatedProfile(url, options)
      : httpFetch(url, options).promise)
    if (isolated && (statusCode === 401 || body?.code === 301 || (body?.code === 200 && body.account === null))) {
      throw new Error('登录已过期或Cookie无效')
    }
    if (statusCode !== 200 || (isolated && !body?.account?.id)) {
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
    if (!isolated) void this.refreshLoginToken(cookie)
    return {
      name: info.name || '网易云音乐用户',
      avatar: info.avatar,
      userId: info.userId || String(body.account.id),
    }
  },

  refreshLoginToken(cookie, force = false, startup, resolved) {
    if (!cookie) return Promise.resolve({ success: false, reason: 'no cookie' })
    const original = capturePlaylistAccount('wy')
    if (sanitizeCookie(original.cookie) !== sanitizeCookie(cookie)) return Promise.resolve({ success: false, reason: 'stale' })
    if (refreshing?.version === original.version) return refreshing.task
    const REFRESH_INTERVAL = 60 * 60 * 1000
    const shouldRefresh = () => force || (Date.now() - lastTokenRefreshAt >= REFRESH_INTERVAL &&
      Date.now() - wyLastAttemptAt >= 10 * 60 * 1000)
    if (!shouldRefresh()) return Promise.resolve(Date.now() - lastTokenRefreshAt < REFRESH_INTERVAL
      ? { success: true, skipped: true } : { success: false, skipped: true, reason: 'backoff (recent attempt failed)' })
    const currentAccount = () => isCurrentPlaylistAccount(original)
    let prepared
    const task = Promise.resolve().then(async () => {
      if (!currentAccount()) return { success: false, reason: 'stale' }
      const initial = settingState.setting
      const shared = initial['sync.webdav.autoSync'] && initial['sync.webdav.syncCookies'] && initial['sync.webdav.url']
      let accountModule
      if (shared) {
        try {
          accountModule = await import('@/core/platformAccount')
          const { prepareWebDAVCookieRenewal } = await import('@/core/sync/webdavSync')
          const first = startup ?? await accountModule.waitForStartupCookieSync()
          prepared = await prepareWebDAVCookieRenewal('wy', currentAccount, undefined, first, {
            identity: accountModule.rememberedIdentity('wy', original.cookie),
            commit: (candidate, sameAccount, apply) => {
              if (!currentAccount()) return
              if (sameAccount) applyWyPlaylistSessionRotation(capturePlaylistAccount('wy'), candidate, apply)
              else apply()
            },
          }, resolved)
        } catch { /* WebDAV availability does not block local renewal. */ }
      }
      if (!currentAccount()) return { success: false, reason: 'stale' }
      if (prepared?.conflict) return { success: false, skipped: true, reason: 'conflict' }
      if (!shouldRefresh()) return { success: true, skipped: true }
      const account = capturePlaylistAccount('wy')
      cookie = sanitizeCookie(account.cookie)
      if (!cookie) return { success: false, reason: 'no cookie' }
      const stillCurrent = () => currentAccount() && capturePlaylistAccount('wy').cookie === account.cookie
      wyLastAttemptAt = Date.now()
      const csrfToken = (cookie.match(/__csrf=([^;]+)/) || [])[1] || ''
      const payload = weapi({ csrf_token: csrfToken })
      const body = `params=${encodeURIComponent(payload.params)}&encSecKey=${encodeURIComponent(payload.encSecKey)}`
      let timeout
      const result = await Promise.race([
        requestWyRenewal(cookie, body),
        new Promise(resolve => { timeout = setTimeout(() => resolve({ code: -1, musicU: '', csrf: '', rawBody: 'renewal timeout' }), 30000) }),
      ]).finally(() => clearTimeout(timeout))
      if (!stillCurrent()) return { success: false, reason: 'stale' }
      if (result.code !== 200) {
        const reason = result.rawBody || `接口返回 code=${result.code ?? 'unknown'}`
        log.error(`ACCOUNT cookie_refresh_failed platform=wy stage=refresh reason=unknown code=${result.code ?? 'unknown'}`)
        return { success: false, reason }
      }
      const newCookie = result.musicU
        ? normalizeWyCookie(account.cookie, { MUSIC_U: result.musicU, __csrf: result.csrf })
        : account.cookie
      if (result.musicU && newCookie !== account.cookie) {
        if (readCookieField(newCookie, 'MUSIC_U') !== result.musicU)
          return { success: false, reason: 'invalid renewed cookie' }
        let proof
        if (prepared?.sameTarget() && accountModule) {
          proof = await accountModule.verifyWebDAVCookieCandidate('wy', sanitizeCookie(newCookie), stillCurrent)
          if (!stillCurrent()) return { success: false, reason: 'stale' }
          if (proof.status === 'invalid') return { success: false, reason: 'invalid renewed cookie' }
          const expected = prepared.proof?.status === 'valid' ? prepared.proof.profile.verifiedAccountId :
            accountModule.rememberedIdentity('wy', account.cookie)?.accountId
          if (proof.status === 'valid' && expected && proof.profile.verifiedAccountId !== expected)
            return { success: false, reason: 'different account' }
        }
        if (!applyWyPlaylistSessionRotation(account, newCookie, () => {
          global.app_event.emit('wy-cookie-set', newCookie, 'renewal', cookie, prepared ? {
            proof, observedRemote: prepared.remoteHash, sameTarget: prepared.sameTarget,
            publish: (value, checked) => prepared.publish(sanitizeCookie(value), checked, () => currentAccount() &&
              sanitizeCookie(capturePlaylistAccount('wy').cookie) === sanitizeCookie(value)),
          } : undefined)
        })) return { success: false, reason: 'stale' }
      }
      lastTokenRefreshAt = Date.now()
      if (!refreshTimer) {
        refreshTimer = setInterval(() => {
          const currentCookie = capturePlaylistAccount('wy').cookie
          if (currentCookie) void this.refreshLoginToken(currentCookie)
        }, REFRESH_INTERVAL)
      }
      return { success: true }
    }).catch(error => {
      const reason = error instanceof Error ? error.message : String(error ?? 'unknown error')
      log.error('ACCOUNT cookie_refresh_failed platform=wy stage=refresh reason=unknown', reason)
      return { success: false, reason }
    }).finally(() => {
      // A deferred local-only edit must still sync when the renewal request fails.
      if (prepared?.deferredUpload && currentAccount() && sanitizeCookie(capturePlaylistAccount('wy').cookie) === sanitizeCookie(cookie))
        prepared.publish(cookie, prepared.proof, currentAccount)
      prepared?.finish()
      if (refreshing?.task === task) refreshing = undefined
    })
    refreshing = { version: original.version, task }
    return task
  },

  /** @param {string} cookie @param {number} retryNum @param {import('@/core/platformPlaylistSession').PlaylistAccount} [account] */
  async getUid(cookie, retryNum = 0, account = undefined) {
    if (account) getSessionCookie(account)
    if (!cookie) throw new Error('Cookie is required to get UID')
    const maxRetries = 3
    const retryDelay = 200
    let authFailed = false

    try {
      const hashedCookie = toMD5(cookie)
      const cachedData = await getWyUidCache(hashedCookie)
      if (account) getSessionCookie(account)
      if (cachedData) {
        if (account) setWyVipType(cachedData.vipType)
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

      if (account) getSessionCookie(account)
      if (statusCode === 200 && body?.code === 200 && !body?.account) {
        authFailed = true
        throw new Error('登录已过期或Cookie无效')
      }
      if (statusCode !== 200 || body?.code !== 200) {
        throw new Error(`网易账号接口返回异常（HTTP ${statusCode} / code=${body?.code}）`)
      }

      const uid = body.account.id
      if (!uid) throw new Error('网易账号接口未返回用户 ID')
      if (account) setWyVipType(body.account.vipType)
      await saveWyUidCache(hashedCookie, String(uid), body.account.vipType)
      return uid
    } catch (error) {
      if (authFailed || (account && !isCurrentPlaylistAccount(account))) throw error
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUid(cookie, retryNum + 1, account)
      } else {
        console.error(
          'WY_USER event=get_uid_failed reason=retry_exhausted error=',
          error instanceof Error ? error.message : error
        )
        throw error
      }
    }
  },

  async likeSong(songId, like, account = capturePlaylistAccount('wy')) {
    const { body, statusCode } = await writeWithSession(account, (cookie) => {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const data = {
        trackId: songId,
        like,
        time: 3,
        alg: 'itembased',
        csrf_token: csrfToken || '',
      }

      return httpFetch('https://music.163.com/weapi/song/like', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36 Edg/108.0.1462.54',
          origin: 'https://music.163.com',
          Referer: 'https://music.163.com',
          cookie,
        },
        form: weapi(data),
      }).promise
    })
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(body?.message || '操作失败，可能是Cookie已失效，请重新登录')
    }
    return body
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
      const rows = new Map()
      const limit = 1000
      let offset = 0
      while (true) {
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
            limit,
            offset,
            includeVideo: true,
            csrf_token: csrfToken || '',
          }),
        })
        const { body } = await requestObj.promise
        if (body?.code !== 200 || !Array.isArray(body.playlist)) throw new Error('获取用户歌单失败')
        const before = rows.size
        for (const item of body.playlist) rows.set(String(item.id), item)
        if (!(body.more === true || body.more === 1)) break
        if (rows.size === before) throw new Error('获取完整网易歌单失败')
        offset += body.playlist.length
      }
      const list = [...rows.values()]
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

  async createPlaylist(name, privacy = '10', account = capturePlaylistAccount('wy')) {
    const data = {
      name,
      privacy,
      type: 'NORMAL',
    }
    const { body, statusCode } = await writeWithSession(account, (cookie) => {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      return httpFetch('https://music.163.com/weapi/playlist/create', {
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
    })
    if (statusCode !== 200 || body?.code !== 200) throw new Error(body?.message || '创建歌单失败')
    return body.playlist
  },

  async deletePlaylist(id, account = capturePlaylistAccount('wy')) {
    const data = {
      ids: '[' + id + ']',
    }
    const { body, statusCode } = await writeWithSession(account, (cookie) => {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      return httpFetch('https://music.163.com/weapi/playlist/remove', {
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
    })
    if (statusCode !== 200 || body?.code !== 200) throw new Error(body?.message || '删除歌单失败')
    return body
  },

  async updatePlaylist(id, name, desc = '', account = capturePlaylistAccount('wy')) {
    const data = {
      '/api/playlist/desc/update': `{"id":${id},"desc":"${desc}"}`,
      '/api/playlist/update/name': `{"id":${id},"name":"${name}"}`,
    }
    const { body, statusCode } = await writeWithSession(account, (cookie) => {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      return httpFetch('https://music.163.com/weapi/batch', {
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
    })
    /** @type {{code?: number, message?: string, '/api/playlist/update/name'?: {code?: number, message?: string}, '/api/playlist/desc/update'?: {code?: number, message?: string}}} */
    const result = /** @type {any} */ (body)
    if (statusCode !== 200 || result?.code !== 200)
      throw new Error(result?.message || '编辑歌单失败')
    return result
  },

  async manipulatePlaylistTracks(op, pid, tracks, account = capturePlaylistAccount('wy')) {
    const trackIds = Array.isArray(tracks) ? tracks.map(String) : [String(tracks)]
    const data = {
      op, // 'add' or 'del'
      pid,
      trackIds: JSON.stringify(trackIds),
      imme: 'true',
    }
    const doRequest = (requestData) =>
      writeWithSession(
        account,
        (cookie) =>
          httpFetch('https://music.163.com/weapi/playlist/manipulate/tracks', {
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
      )

    let response = await doRequest(data).catch((error) => {
      if (error?.body?.code === 512) return { body: error.body }
      throw error
    })
    // This endpoint explicitly requires duplicate IDs when it rejects the original payload with 512.
    if (response.body?.code === 512) {
      response = await doRequest({ ...data, trackIds: JSON.stringify([...trackIds, ...trackIds]) })
    }
    const { body, statusCode } = response
    if (statusCode !== 200 || (body?.code !== 200 && body?.code !== 201))
      throw new Error(body?.message || '操作失败')
    return body
  },

  /**
   * Get followed artist list
   * @param {number} limit
   * @param {number} offset
   */
  async getSublist(limit = 100, offset = 0, retryNum = 0, account = capturePlaylistAccount('wy')) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const requestObj = httpFetch('https://music.163.com/weapi/artist/sublist', {
        method: 'post',
        headers: { cookie: getSessionCookie(account) },
        form: weapi({
          limit,
          offset,
          total: true,
        }),
      })
      const { body } = await requestObj.promise
      getSessionCookie(account)
      if (body.code !== 200) throw new Error('获取关注歌手列表失败')
      return body.data
    } catch (error) {
      if (retryNum < maxRetries && isCurrentPlaylistAccount(account)) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getSublist(limit, offset, retryNum + 1, account)
      } else {
        throw error
      }
    }
  },

  async getSubAlbumList(
    limit = 100,
    offset = 0,
    retryNum = 0,
    account = capturePlaylistAccount('wy')
  ) {
    const maxRetries = 3
    const retryDelay = 200
    try {
      const requestObj = httpFetch('https://music.163.com/weapi/album/sublist', {
        method: 'post',
        headers: { cookie: getSessionCookie(account) },
        form: weapi({
          limit,
          offset,
          total: true,
        }),
      })
      const { body } = await requestObj.promise
      getSessionCookie(account)
      if (body.code !== 200) throw new Error('获取收藏专辑列表失败')
      return body.data
    } catch (error) {
      if (retryNum < maxRetries && isCurrentPlaylistAccount(account)) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getSubAlbumList(limit, offset, retryNum + 1, account)
      } else {
        throw error
      }
    }
  },

  /**
   * Get all followed artists (auto-pagination)
   */
  async getAllSublist(account = capturePlaylistAccount('wy')) {
    let allArtists = []
    let offset = 0
    const limit = 100
    while (true) {
      const artists = await this.getSublist(limit, offset, 0, account)
      allArtists = allArtists.concat(artists)
      if (artists.length < limit) break
      offset += limit
    }
    return allArtists
  },

  /**
   * Get all collected albums (auto-pagination)
   */
  async getAllSubAlbumList(account = capturePlaylistAccount('wy')) {
    let allAlbums = []
    let offset = 0
    const limit = 100
    while (true) {
      const albums = await this.getSubAlbumList(limit, offset, 0, account)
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
  async followSinger(id, isFollow, account = capturePlaylistAccount('wy')) {
    const action = isFollow ? 'sub' : 'unsub'
    const { body, statusCode } = await writeWithSession(
      account,
      (cookie) =>
        httpFetch(`https://music.163.com/weapi/artist/${action}`, {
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
        }).promise
    )
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(body?.message || '操作失败，可能是Cookie已失效，请重新登录')
    }
    return body
  },

  async subAlbum(id, isSub, account = capturePlaylistAccount('wy')) {
    const action = isSub ? 'sub' : 'unsub'
    const { body, statusCode } = await writeWithSession(
      account,
      (cookie) =>
        httpFetch(`https://music.163.com/weapi/album/${action}`, {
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
        }).promise
    )
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(body?.message || '操作失败，可能是Cookie已失效，请重新登录')
    }
    return body
  },

  async subPlaylist(id, isSub, account = capturePlaylistAccount('wy')) {
    const { body, statusCode } = await writeWithSession(account, (cookie) => {
      const csrfToken = (cookie.match(/_csrf=([^(;|$)]+)/) || [])[1]
      const action = isSub ? 'subscribe' : 'unsubscribe'
      return httpFetch(`https://music.163.com/weapi/playlist/${action}`, {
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
      }).promise
    })
    if (statusCode !== 200 || body?.code !== 200) {
      throw new Error(body?.message || '操作失败，可能是Cookie已失效，请重新登录')
    }
    return body
  },

  async scrobble(songId, sourceId, duration, account = capturePlaylistAccount('wy')) {
    const sourceIdStr = String(sourceId)
    const postLogs = (logs) =>
      writeWithSession(account, (rawCookie) => {
        const cookie = forceOsxCookie(rawCookie)
        const header = buildEapiHeader(cookie)
        return httpFetch('https://clientlog.music.163.com/eapi/feedback/weblog', {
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
      })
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
  },
}
