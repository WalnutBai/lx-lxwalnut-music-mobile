import { getCachedOwnedPlaylist, type TxPlaylistInfo } from '@/store/user/state'
/**
 * QQ Music user API module
 * Based on QQMusicApi-source project implementation
 * Used to fetch user playlists, collected playlists, collected music, etc.
 */

import { fetchIsolatedProfile, httpFetch } from '../../request'
import { zzcSign } from './utils/crypto'
import { txLog } from '@/utils/log'
import { extractAccountInfo } from '@/utils/accountInfo'
import { buildQQComm, createQQDevice, getQQQimei, parseQQCookieCredential } from './login'
import {
  fingerprintQQMusicKey,
  getQQCookieValue as getCookieValue,
  normalizeQQAccountId,
  QQAuthenticationError,
  readQQCookie,
} from './qqCookie'
import {
  captureQQSession,
  hasQQAuthenticationRejection,
  isCurrentQQAccount,
  isCurrentQQSession,
  withQQBusinessAuth,
} from './qqSessionAccess'
import { postQQAuth } from './qqAuthRequest'
import musicSearch from './musicSearch'
import type { TxSearchFixInfo } from '@/utils/txSongMetaFix'
import { rememberQQTrackId } from './qqTrackIdentity'
import { parseQQCount, parseQQDissPage } from './qqDiss'

const TX_API_HOST = 'c.y.qq.com'
/*
  Song-count normalization shared with the wy/kg mappers: first POSITIVE candidate wins.
  A plain `||` chain stops at a truthy string such as "0" and hands a fake zero (typed as
  number) to the caller, which no display-side fallback can recover from.
*/
const SONG_COUNT_KEYS = [
  'song_cnt',
  'songCount',
  'songNum',
  'songnum',
  'music_num',
  'count',
] as const
const readSongCount = (source: any) => {
  let zero: number | undefined
  for (const key of SONG_COUNT_KEYS) {
    const count = parseQQCount(source?.[key])
    if (count === 0) zero = 0
    else if (count !== undefined) return count
  }
  return zero
}
const pickSongCount = (source: any): number => readSongCount(source) ?? 0
const buildAuthComm = (
  cookie: string,
  base: Record<string, unknown> = {},
  loginSource?: ReturnType<typeof captureQQSession>['loginSource']
) => {
  const credential = parseQQCookieCredential(cookie)
  const comm: Record<string, unknown> = { ct: 24, cv: 1800, ...base }
  if (credential) {
    comm.qq = String(credential.musicid)
    comm.authst = credential.musickey
    const source = loginSource ?? credential.loginSource
    comm.tmeLoginType =
      source === 'native' ? credential.legacyLoginType : (credential.cookieLoginType ?? 0)
  }
  return comm
}

const hash33 = (value: string) => {
  let hash = 5381
  for (let index = 0; index < value.length; index++) hash += (hash << 5) + value.charCodeAt(index)
  return hash & 0x7fffffff
}

const TX_MUSIC_U_FCG = 'https://u.y.qq.com/cgi-bin/musics.fcg'

interface QQJsonResponse {
  statusCode: number
  body: any
}
const receiveQQJson = (response: Promise<unknown>) => response as Promise<QQJsonResponse>

const positiveWireId = (value: unknown) => {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

type QQReadSnapshot = ReturnType<typeof captureQQSession>
const QQ_READ_MAX_ATTEMPTS = 4
const QQ_READ_RETRY_DELAY = 200
const retryQQRead = async <T>(
  retryNum: number,
  read: (snapshot: QQReadSnapshot, attempt: number) => Promise<T>
): Promise<T> => {
  const account = captureQQSession()
  let snapshot = account
  for (let attempt = retryNum + 1; ; attempt++) {
    if (!snapshot.cookie) throw new Error('未设置QQ音乐Cookie')
    try {
      return await read(snapshot, attempt)
    } catch (error) {
      if (
        !(attempt < QQ_READ_MAX_ATTEMPTS) ||
        !isCurrentQQAccount(account) ||
        error instanceof QQAuthenticationError
      )
        throw error
      await new Promise((resolve) => setTimeout(resolve, QQ_READ_RETRY_DELAY))
      if (!isCurrentQQAccount(account)) throw new QQAuthenticationError()
      snapshot = captureQQSession()
    }
  }
}

type PlaylistWriteMethod = 'AddSonglist' | 'DelSonglist'
type PlaylistTarget = { dirId: number; tid: number }
type WriteTrack = { mid: string; songId: number; fix?: TxSearchFixInfo }

export default {
  /**
   * Extract uin from Cookie
   * Supports QQ login (uin=xxx) and WeChat login (wxUin=xxx or wxuin=xxx)
   */
  extractUin(cookie: string): string | null {
    return readQQCookie(cookie).musicid || getCookieValue(cookie, 'euin') || null
  },

  async getUserInfo(
    cookie = captureQQSession().cookie,
    mode: 'profile' | 'renewed-key' | 'manual' = 'profile'
  ): Promise<{ name: string; avatar: string; uin: string; verifiedAccountId?: string }> {
    const { kind, loginType, musicid, musickey, skey, identityConflict } = readQQCookie(cookie)
    if (!musicid || (!musickey && !skey) || (mode === 'manual' && identityConflict)) {
      if (mode === 'manual') throw new QQAuthenticationError()
      throw new Error('QQ音乐凭证不完整')
    }

    if (musickey && (!skey || mode !== 'profile')) {
      const native = kind === 'phone'
      // Upstream vip_login_base uses type 1 for MusicKey verification.
      const device = native ? createQQDevice() : undefined
      const comm = device
        ? buildQQComm(device, await getQQQimei(device), { musicid, musickey, loginType: 1 })
        : { ...buildAuthComm(cookie), uin: musicid, cv: 0, format: 'json', tmeLoginType: loginType }
      const payload = {
        comm,
        req_0: native
          ? { module: 'VipLogin.VipLoginInter', method: 'vip_login_base', param: {} }
          : { module: 'music.UserInfo.userInfoServer', method: 'GetLoginUserInfo', param: {} },
      }
      let requestBody = JSON.stringify(payload)
      if (!native && /^\d+$/.test(musicid)) {
        requestBody = JSON.stringify({ ...payload, comm: { ...comm, uin: 0 } }).replace(
          '"uin":0',
          `"uin":${musicid}`
        )
      }
      const sign = native ? await zzcSign(requestBody) : undefined
      const query = sign ? `?sign=${encodeURIComponent(sign)}&_=${Date.now()}` : ''
      const { body, statusCode } = await postQQAuth(cookie, requestBody, query, mode === 'manual')
      if (
        (statusCode === 200 && hasQQAuthenticationRejection(body)) ||
        (mode === 'manual' && statusCode === 401)
      )
        throw new QQAuthenticationError()
      const data = body?.req_0?.data
      const ownInfo = native ? data : data?.info
      if (
        statusCode !== 200 ||
        body?.code !== 0 ||
        body?.req_0?.code !== 0 ||
        ((!native || mode === 'manual') &&
          (!ownInfo ||
            typeof ownInfo !== 'object' ||
            Array.isArray(ownInfo) ||
            !Object.keys(ownInfo).length))
      ) {
        throw new Error('QQ音乐用户信息验证失败')
      }
      const info = extractAccountInfo(ownInfo ?? {})
      let nickname = typeof ownInfo?.nick === 'string' ? ownInfo.nick.trim() : info.name
      let avatar = info.avatar
      const suppliedId = ownInfo?.str_musicid ?? ownInfo?.uin ?? ownInfo?.musicid
      const returnedId =
        typeof suppliedId === 'string' || Number.isSafeInteger(suppliedId)
          ? normalizeQQAccountId(String(suppliedId).trim())
          : ''
      if (!native && suppliedId != null && !returnedId) throw new Error('QQ音乐用户信息验证失败')
      if (/^\d+$/.test(returnedId) && returnedId !== musicid && kind !== 'wechat') {
        throw new QQAuthenticationError()
      }
      // Other self-profile ID fields may use a different namespace. Only use one
      // when the server explicitly returns the matching account ID.
      const alternateId = ownInfo?.userId ?? ownInfo?.userid ?? ownInfo?.user_id
      const verifiedId = returnedId || (
        (typeof alternateId === 'string' || Number.isSafeInteger(alternateId)) &&
        normalizeQQAccountId(String(alternateId).trim()) === musicid ? musicid : ''
      )
      if ((!native || mode === 'manual') && !verifiedId && !nickname)
        throw new Error('QQ音乐用户信息验证失败')
      if (native && mode === 'profile' && (!nickname || !avatar)) {
        try {
          const homepage = {
            comm,
            req_0: {
              module: 'music.UnifiedHomepage.UnifiedHomepageSrv',
              method: 'GetHomepageHeader',
              param: { uin: this.extractEuin(cookie) || musicid, IsQueryTabDetail: 1 },
            },
          }
          const homepageSign = await zzcSign(JSON.stringify(homepage))
          const response = await receiveQQJson(
            httpFetch(TX_MUSIC_U_FCG, {
              method: 'post',
              params: { sign: homepageSign, _: String(Date.now()) },
              headers: { Cookie: cookie },
              body: homepage,
            }).promise
          )
          const base = response.body?.req_0?.data?.Info?.BaseInfo
          if (
            response.statusCode === 200 &&
            response.body?.code === 0 &&
            response.body?.req_0?.code === 0
          ) {
            if (typeof base?.Name === 'string' && base.Name.trim()) nickname = base.Name
            if (typeof base?.Avatar === 'string' && base.Avatar.trim()) avatar = base.Avatar
          }
        } catch {
          txLog?.warn('user_profile_fetch_failed method=GetHomepageHeader action=keep_default')
        }
      }
      return {
        name: nickname || `QQ音乐用户 ${musicid}`,
        avatar:
          avatar ||
          (kind !== 'wechat' && /^\d+$/.test(musicid)
            ? `https://q1.qlogo.cn/g?b=qq&nk=${musicid}&s=640`
            : ''),
        uin: musicid,
        ...(mode === 'manual' && verifiedId ? { verifiedAccountId: verifiedId } : {}),
      }
    }

    // Preserve the original skey-first profile route, including mixed Web cookies.
    const url = `https://${TX_API_HOST}/rsc/fcgi-bin/fcg_get_profile_homepage.fcg`
    const options = {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Referer: 'https://y.qq.com/',
        Cookie: cookie,
        Accept: 'application/json',
      },
      params: {
        g_tk: String(hash33(skey)),
        format: 'json',
        inCharset: 'utf-8',
        outCharset: 'utf-8',
        notice: '0',
        cid: '205360838',
        needNewCode: '0',
        loginUin: musicid,
        hostUin: '0',
        userid: musicid,
        reqfrom: '1',
      },
    }
    const { body, statusCode } = await receiveQQJson(
      mode === 'manual' ? fetchIsolatedProfile(url, options) : httpFetch(url, options).promise
    )
    if (
      (statusCode === 200 && hasQQAuthenticationRejection(body)) ||
      (mode === 'manual' && statusCode === 401)
    )
      throw new QQAuthenticationError()
    const info = extractAccountInfo(body)
    if (
      statusCode !== 200 ||
      body?.code !== 0 ||
      (mode === 'manual' && !info.userId && !info.name)
    ) {
      throw new Error('QQ音乐用户信息验证失败')
    }
    return {
      name: info.name || `QQ音乐用户 ${musicid}`,
      avatar:
        info.avatar ||
        (/^\d+$/.test(musicid) ? `https://q1.qlogo.cn/g?b=qq&nk=${musicid}&s=640` : ''),
      uin: musicid,
    }
  },

  /**
   * Get user-created playlists
   * Including self-created playlists and "My Favorites" collection
   */
  async getUserPlaylists(retryNum = 0): Promise<any> {
    let signed = false
    return retryQQRead(retryNum, async (snapshot, attempt) => {
      const { cookie } = snapshot
      if (!signed) {
        signed = Boolean(
          parseQQCookieCredential(cookie) &&
            !getCookieValue(cookie, 'skey') &&
            !getCookieValue(cookie, 'p_skey')
        )
      }
      if (signed) return this.getCreatedPlaylistsAttempt(snapshot, attempt)

      const uin = this.extractUin(cookie)
      if (!uin) {
        throw new Error('Cookie中未找到uin')
      }

      const size = 200
      const entries = new Map()
      let offset = 0
      for (;;) {
        if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
        const bodyData =
          'hostUin=0&hostuin=' +
          uin +
          '&sin=' +
          offset +
          '&size=' +
          size +
          '&g_tk=5381&loginUin=' +
          uin +
          '&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0'
        const { body } = await withQQBusinessAuth(
          captureQQSession(),
          true,
          async (currentCookie) =>
            receiveQQJson(
              httpFetch(`https://${TX_API_HOST}/rsc/fcgi-bin/fcg_user_created_diss`, {
                method: 'POST',
                headers: {
                  'User-Agent':
                    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                  Referer: 'https://y.qq.com/portal/profile.html',
                  Cookie: currentCookie,
                  'Content-Type': 'application/x-www-form-urlencoded',
                  Accept: 'application/json',
                },
                body: bodyData,
              }).promise
            ),
          (response) => response.statusCode === 200 && hasQQAuthenticationRejection(response.body)
        )
        const data = body?.data
        const page =
          data?.diss_list ?? data?.disslist ?? (data?.hostname && offset === 0 ? [] : null)
        if (!Array.isArray(page)) throw new Error('获取用户歌单失败')
        const before = entries.size
        for (const diss of page) entries.set(String(diss.dissid || diss.tid || diss.id), diss)
        offset += page.length
        const total = Number(data?.total ?? data?.totalnum ?? 0)
        if (!data?.hasmore && !(total > offset) && page.length < size) break
        if (entries.size === before) throw new Error('获取完整 QQ 自建歌单失败')
      }
      const dissList = [...entries.values()]

      const excludeDirids = [202, 205, 206]
      const filteredCreatedList = dissList.filter(
        (diss: any) => !excludeDirids.includes(diss.dirid)
      )

      const createdPlaylists = filteredCreatedList.map((diss: any) => {
        let cover = diss.disslogo || diss.diss_cover || diss.cover || ''
        if (diss.dirid === 201) {
          cover =
            cover && cover !== '?n=1'
              ? cover
              : 'https://y.gtimg.cn/mediastyle/yqq/img/icon_favorite.png'
        }
        return {
          id: String(diss.dissid || diss.tid || diss.id),
          tid: diss.dissid || diss.tid || diss.id,
          dirid: diss.dirid,
          name: diss.dissname || diss.diss_name || diss.title || '未知歌单',
          cover: cover,
          songCount: pickSongCount(diss),
          desc: diss.dissdesc || diss.desc || '',
          isFavorites: diss.dirid === 201,
          isCollected: false,
        }
      })

      return createdPlaylists
    })
  },

  async resolveOwnedPlaylist(
    snapshot: ReturnType<typeof captureQQSession>,
    find: (entry: TxPlaylistInfo) => boolean
  ): Promise<PlaylistTarget | undefined> {
    if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
    if (readQQCookie(snapshot.cookie).identityConflict) {
      throw new Error('QQ音乐凭证中的账号标识冲突，请重新登录后再写入歌单')
    }
    const getTarget = (entry: TxPlaylistInfo | undefined) => {
      const dirId = positiveWireId(entry?.dirid)
      const tid = positiveWireId(entry?.tid ?? entry?.id)
      return dirId && tid ? { dirId, tid } : undefined
    }
    const cached = getTarget(getCachedOwnedPlaylist(snapshot.accountVersion, find))
    if (cached) return cached
    const playlists = await this.getUserPlaylists()
    if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
    return getTarget(playlists.find((item: TxPlaylistInfo) => !item.isCollected && find(item)))
  },

  async resolvePlaylistWriteTarget(
    listId: string,
    snapshot: ReturnType<typeof captureQQSession>
  ): Promise<PlaylistTarget> {
    const target = await this.resolveOwnedPlaylist(
      snapshot,
      (item) => String(item.id).replace(/^tx__/, '') === listId || String(item.tid) === listId
    )
    if (!target) throw new Error('无法确认此 QQ 歌单属于当前账号，未写入')
    return target
  },

  async resolvePlaylistWriteTracks(
    method: PlaylistWriteMethod,
    songMids: string[],
    snapshot: ReturnType<typeof captureQQSession>,
    songMeta?: Record<string, { name: string; singer: string }>
  ) {
    const adding = method === 'AddSonglist'
    const resolve = async (value: string): Promise<WriteTrack | undefined> => {
      const mid = value.trim()
      if (!mid) return
      if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
      if (/^\d+$/.test(mid)) {
        const songId = positiveWireId(mid)
        return songId ? { mid, songId } : undefined
      }

      let songId = positiveWireId(await this.getSongIdByMid(mid))
      if (!songId && adding) {
        await new Promise((resolve) => setTimeout(resolve, 600))
        if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
        songId = positiveWireId(await this.getSongIdByMid(mid))
      }
      if (songId) return { mid, songId }
      const meta = adding ? songMeta?.[mid] : undefined
      if (!meta?.name) return
      if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
      const fix = await this.searchSongIdByName(meta.name, meta.singer)
      songId = positiveWireId(fix?.songId)
      if (fix && songId) return { mid, songId, fix }
    }

    const resolved = adding ? await Promise.all(songMids.map(resolve)) : []
    if (!adding) for (const mid of songMids) resolved.push(await resolve(mid))
    const tracks: WriteTrack[] = []
    const failedMids: string[] = []
    resolved.forEach((track, index) => {
      if (track) tracks.push(track)
      else failedMids.push(songMids[index].trim())
    })
    return { tracks, failedMids }
  },

  async writePlaylistTracks(
    method: PlaylistWriteMethod,
    listId: string,
    songMids: string[],
    songMeta?: Record<string, { name: string; singer: string }>
  ) {
    const snapshot = captureQQSession()
    if (!snapshot.cookie) throw new Error('未设置QQ音乐Cookie')
    const target = await this.resolvePlaylistWriteTarget(listId, snapshot)
    return this.writeResolvedPlaylistTracks(method, target, snapshot, songMids, songMeta)
  },

  async writeResolvedPlaylistTracks(
    method: PlaylistWriteMethod,
    target: PlaylistTarget,
    snapshot: ReturnType<typeof captureQQSession>,
    songMids: string[],
    songMeta?: Record<string, { name: string; singer: string }>
  ) {
    const { tracks, failedMids } = await this.resolvePlaylistWriteTracks(
      method,
      songMids,
      snapshot,
      songMeta
    )
    const adding = method === 'AddSonglist'
    const label = adding ? '添加歌曲' : '删除歌曲'
    if (!tracks.length) {
      txLog.warn(
        `playlist_write_failed method=${method} stage=track_resolution submitted=0 unresolved=${failedMids.length}`
      )
      throw new Error(adding ? '没有有效的歌曲可以添加' : '没有有效的歌曲可以删除')
    }

    if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
    const isLikedPlaylist = target.dirId === 201
    const payload = {
      comm: adding
        ? { ct: 11, cv: 14090008, v: 14090008, chid: '10003505', tmeAppID: 'qqmusic' }
        : { ct: 24, cv: 1800 },
      req_0: {
        module: 'music.musicasset.PlaylistDetailWrite',
        method,
        param: {
          ...target,
          bFmtUtf8: true,
          v_songInfo: tracks.map(({ songId }) => ({ songId, songType: 13 })),
        },
      },
    }

    let failure: Error | undefined
    let failureDetails = ''
    try {
      const body = await this.sendSignedRequest(payload, snapshot)
      const reply = body?.req_0
      const data = reply?.data
      const retCode = data?.retCode
      const errorCodes = [body?.code, reply?.code, retCode]
      const errorIndex = errorCodes.findIndex((code) => code != null && code !== 0)
      const explicitError = errorCodes[errorIndex]
      if (errorIndex !== -1) {
        const safeCode = (code: unknown) =>
          typeof code === 'number' && Number.isSafeInteger(code) ? code : '-'
        failureDetails = ` layer=${['outer', 'inner', 'retCode'][errorIndex]} outer=${safeCode(body?.code)} inner=${safeCode(reply?.code)} retCode=${safeCode(retCode)}`
        failure =
          explicitError === 1000 || explicitError === 1001
            ? new QQAuthenticationError()
            : new Error(`${label}失败，错误码: ${explicitError}`)
      } else if (
        errorCodes.some((code) => code !== 0) ||
        (adding && positiveWireId(data?.result?.dirId) !== target.dirId)
      ) {
        failure = new Error(`${label}结果未确认；未自动重试`)
      }
    } catch (error) {
      failure =
        error instanceof QQAuthenticationError ? error : new Error(`${label}结果未确认；未自动重试`)
    }
    if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
    if (failure) {
      txLog.warn(
        `playlist_write_failed method=${method} target=${isLikedPlaylist ? 'liked' : 'playlist'} submitted=${tracks.length} confirmed=0${failureDetails}`
      )
      throw failure
    }

    for (const track of tracks) rememberQQTrackId(track.fix?.songmid ?? track.mid, track.songId)
    return {
      isLikedPlaylist,
      confirmed: tracks.length,
      confirmedIds: tracks.map(({ songId }) => String(songId)),
      failedMids,
      fixedSongs: tracks.flatMap(({ mid, fix }) => (fix ? [{ oldMid: mid, fix }] : [])),
    }
  },

  async addSongToPlaylist(
    listId: string,
    songMids: string[],
    songMeta?: Record<string, { name: string; singer: string }>
  ): Promise<any> {
    const result = await this.writePlaylistTracks('AddSonglist', listId, songMids, songMeta)
    return {
      success: true,
      message: '添加成功',
      isLikedPlaylist: result.isLikedPlaylist,
      resolvedCount: result.confirmed,
      confirmedIds: result.confirmedIds,
      failedCount: result.failedMids.length,
      failedMids: result.failedMids,
      fixedSongs: result.fixedSongs,
    }
  },

  /**
   * Extract euin (encrypted UIN) from Cookie
   */
  extractEuin(cookie: string): string | null {
    if (!cookie) return null
    return getCookieValue(cookie, 'euin') || null
  },

  /**
   * Send signed request
   */
  async sendSignedRequest(payload: any, snapshot = captureQQSession()): Promise<any> {
    const module = payload?.req_0?.module || ''
    const method = payload?.req_0?.method || ''
    const readOnly = [
      'music.musicasset.PlaylistBaseRead',
      'music.musicasset.PlaylistFavRead',
      'music.musicasset.AlbumFavRead',
      'music.srfDissInfo.DissInfo',
    ].includes(module)
    const playlistWrite = [
      'music.musicasset.PlaylistBaseWrite',
      'music.musicasset.PlaylistDetailWrite',
      'music.musicasset.PlaylistFavWrite',
    ].includes(module)
    if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
    const response = await withQQBusinessAuth(
      captureQQSession(),
      readOnly,
      async (cookie, requestedSession) => {
        const signedPayload = {
          ...payload,
          comm: buildAuthComm(cookie, payload?.comm || {}, requestedSession.loginSource),
        }
        const sign = await zzcSign(JSON.stringify(signedPayload))
        if (!isCurrentQQSession(requestedSession)) throw new QQAuthenticationError()
        const writeReply = (http: number | '-', body?: any) => {
          if (!playlistWrite) return
          const data = body?.req_0?.data
          const code = (value: unknown) =>
            typeof value === 'number' && Number.isSafeInteger(value) ? value : '-'
          const outer = code(body?.code)
          const inner = code(body?.req_0?.code)
          const ret = code(data?.retCode)
          const favResult = code(data?.result)
          const failed =
            (http !== '-' && http !== 200) ||
            [outer, inner, ret, favResult].some((value) => value !== '-' && value !== 0)
          const dirId = positiveWireId(payload.req_0.param?.dirId)
          const confirmed =
            http === 200 &&
            inner === 0 &&
            (outer === 0 || (outer === '-' && module !== 'music.musicasset.PlaylistDetailWrite')) &&
            (module === 'music.musicasset.PlaylistFavWrite'
              ? (data?.result == null || favResult === 0) && !data?.v_failedPlaylistId?.length
              : ret === 0 &&
                (method !== 'AddSonglist' ||
                  (Boolean(dirId) && positiveWireId(data?.result?.dirId) === dirId)))
          txLog.info?.(
            'qq_playlist_write_reply',
            `method=${method} status=${failed ? 'failed' : confirmed ? 'confirmed' : 'unknown'} http=${http} outer=${outer} inner=${inner} ret=${ret} result_code=${favResult} key=${fingerprintQQMusicKey(String(signedPayload.comm.authst ?? ''))}`
          )
        }
        return receiveQQJson(
          httpFetch(`${TX_MUSIC_U_FCG}?sign=${sign}`, {
            method: 'POST',
            headers: {
              'User-Agent': 'QQMusic 14090508(android 12)',
              Referer: 'https://y.qq.com/',
              Cookie: cookie,
            },
            body: signedPayload,
          }).promise
        ).then(
          (reply) => {
            writeReply(reply.statusCode, reply.body)
            return reply
          },
          (error: unknown) => {
            writeReply('-')
            throw error
          }
        )
      },
      (response) => response.statusCode === 200 && hasQQAuthenticationRejection(response.body)
    )
    const { body, statusCode } = response
    if (statusCode !== 200 || (body?.code !== undefined && body.code !== 0) || body?.req_0?.code) {
      txLog.warn(
        `request_failed module=${module} method=${method} status=${statusCode} outer=${typeof body?.code === 'number' ? body.code : '-'} inner=${typeof body?.req_0?.code === 'number' ? body.req_0.code : '-'}`
      )
    }
    if (statusCode !== 200) throw new Error(`HTTP请求失败，状态码: ${statusCode}`)
    return body
  },

  /**
   * Get user-created playlists (using new API)
   */
  async getCreatedPlaylists(retryNum = 0): Promise<any> {
    return retryQQRead(retryNum, (snapshot, attempt) =>
      this.getCreatedPlaylistsAttempt(snapshot, attempt)
    )
  },

  async getCreatedPlaylistsAttempt(snapshot: QQReadSnapshot, attempt: number): Promise<any> {
    const { cookie } = snapshot
    const uin = this.extractUin(cookie)
    if (!uin) {
      txLog.warn(
        `user_playlists_request_failed stage=extract_uin reason=parse_failed hasUin=${cookie.includes('uin=')} hasQqmusicUin=${cookie.includes('qqmusic_uin=')} attempt=${attempt} maxAttempts=${QQ_READ_MAX_ATTEMPTS}`
      )
      throw new Error('Cookie中未找到uin')
    }
    const payload = {
      comm: { ct: 24, cv: 1800 },
      req_0: {
        module: 'music.musicasset.PlaylistBaseRead',
        method: 'GetPlaylistByUin',
        param: { uin: String(uin) },
      },
    }

    const body = await this.sendSignedRequest(payload, snapshot)

    if (body.code !== 0 || body.req_0?.code !== 0) {
      txLog.warn(
        `user_playlists_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} reason=unknown attempt=${attempt} maxAttempts=${QQ_READ_MAX_ATTEMPTS}`
      )
      throw new Error('获取用户自建歌单失败')
    }

    const data = body.req_0.data
    if (!data) throw new Error('获取用户自建歌单失败')
    const playlists = data.v_playlist || []

    const excludeDirids = [202, 205, 206]
    const filteredPlaylists = playlists.filter((p: any) => !excludeDirids.includes(p.dirId))

    return filteredPlaylists.map((p: any) => ({
      id: String(p.tid),
      tid: p.tid,
      dirid: p.dirId,
      name: p.dirName,
      cover: p.picUrl || p.bigpicUrl || '',
      songCount: pickSongCount(p),
      desc: p.desc || '',
      isFavorites: p.dirId === 201,
      isCollected: false,
      createTime: p.createTime,
      updateTime: p.updateTime,
    }))
  },

  /**
   * Get user's favorited songs (My Favorites)
   */
  async getFavSongs(begin = 0, pageSize = 30, retryNum = 0): Promise<any> {
    return retryQQRead(retryNum, async (snapshot, attempt) => {
      const { cookie } = snapshot
      const euin = this.extractEuin(cookie)

      const param: Record<string, unknown> = {
        disstid: 0,
        dirid: 201,
        tag: true,
        song_begin: begin,
        song_num: pageSize,
        userinfo: true,
        orderlist: true,
      }
      if (euin) param.enc_host_uin = euin

      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.srfDissInfo.DissInfo',
          method: 'CgiGetDiss',
          param,
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_songs_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${attempt} maxAttempts=${QQ_READ_MAX_ATTEMPTS}`
        )
        throw new Error('获取收藏歌曲失败')
      }

      const data = body.req_0?.data || {}
      if (data.retCode != null && data.retCode !== 0) throw new Error('获取收藏歌曲失败')
      const dissPage = parseQQDissPage(data, begin, readSongCount(data.dirinfo))
      if (!dissPage) throw new Error('获取收藏歌曲失败')
      const { list: songs, total, hasMore } = dissPage
      for (const song of songs) rememberQQTrackId(song.songmid || song.mid, song.id)

      return {
        list: songs.map((song: any) => ({
          id: song.id,
          mid: String(song.id),
          songmid: song.songmid || song.mid,
          name: song.title || song.name,
          singer: (song.singer || []).map((s: any) => s.name).join('/'),
          albumName: song.album?.name || '',
          albumMid: song.album?.mid || '',
          interval: song.interval || 0,
          source: 'tx',
        })),
        total,
        hasMore,
        dirInfo: {
          id: data.dirinfo?.id,
          name: data.dirinfo?.title,
          songCount: total ?? 0,
        },
      }
    })
  },

  /**
   * Get user's collected playlists
   */
  async getFavPlaylists(page = 1, pageSize = 30, retryNum = 0): Promise<any> {
    return retryQQRead(retryNum, async (snapshot, attempt) => {
      const { cookie } = snapshot
      const euin = this.extractEuin(cookie)

      const param: Record<string, unknown> = {
        offset: (page - 1) * pageSize,
        size: pageSize,
      }
      if (euin) param.uin = euin

      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.PlaylistFavRead',
          method: 'CgiGetPlaylistFavInfo',
          param,
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_playlists_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${attempt} maxAttempts=${QQ_READ_MAX_ATTEMPTS}`
        )
        throw new Error('获取收藏歌单失败')
      }

      const data = body.req_0.data
      if (!data) throw new Error('获取收藏歌单失败')
      const playlists = data.v_list || []
      const total = data.total || data.number || 0

      return {
        list: playlists.map((p: any) => ({
          id: String(p.tid),
          tid: p.tid,
          dirid: p.dirId,
          name: p.name,
          cover: p.logo || p.albumPicUrl || '',
          songCount: pickSongCount(p),
          desc: '',
          isFavorites: false,
          isCollected: true,
          nickname: p.nickname || '',
          createTime: p.createtime,
          updateTime: p.updateTime,
        })),
        total,
        page,
        pageSize,
        hasMore: data.hasmore === 1 || data.hasmore === true,
      }
    })
  },

  /**
   * Remove songs from playlist
   * @param listId Playlist ID
   * @param songMids Song mid list
   */
  async removeSongFromPlaylist(listId: string, songMids: string[]): Promise<any> {
    const result = await this.writePlaylistTracks('DelSonglist', listId, songMids)
    return {
      success: true,
      message: '删除成功',
      removedCount: result.confirmed,
      isLikedPlaylist: result.isLikedPlaylist,
      confirmedIds: result.confirmedIds,
      failedCount: result.failedMids.length,
      failedMids: result.failedMids,
    }
  },

  /**
   * Delete playlist
   */
  async deletePlaylist(dirid: number): Promise<any> {
    const snapshot = captureQQSession()
    const cookie = snapshot.cookie

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    if (dirid === 201) {
      throw new Error('不能删除"我喜欢"歌单')
    }

    try {
      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.PlaylistBaseWrite',
          method: 'DelPlaylist',
          param: { dirId: dirid },
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      const retCode = body?.req_0?.data?.retCode
      if (retCode === 1000 || retCode === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (retCode !== 0) {
        if (retCode === undefined || retCode === null) {
          throw new Error('删除歌单失败')
        }
        throw new Error(`删除歌单失败，错误码: ${retCode}`)
      }

      return {
        success: true,
        message: '删除成功',
        dirid: body?.req_0?.data?.dirid,
      }
    } catch (error) {
      txLog.error(`playlist_delete_failed stage=api_request dirid=${dirid}`)
      throw error
    }
  },

  /**
   * Create playlist
   * @param name Playlist name
   */
  async createPlaylist(name: string): Promise<any> {
    const snapshot = captureQQSession()
    const cookie = snapshot.cookie

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.PlaylistBaseWrite',
          method: 'AddPlaylist',
          param: { dirName: name },
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      const retCode = body?.req_0?.data?.retCode
      if (retCode === 1000 || retCode === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (retCode !== 0) {
        throw new Error(`创建歌单失败，错误码: ${retCode}`)
      }

      const newDirid = body?.req_0?.data?.dirid

      return {
        success: true,
        message: '创建成功',
        dirid: newDirid,
        name: name,
      }
    } catch (error) {
      txLog.error(`playlist_create_failed stage=api_request`)
      throw error
    }
  },

  async searchSongIdByName(name: string, singer: string): Promise<TxSearchFixInfo | null> {
    try {
      const keyword = singer ? `${name} ${singer}` : name
      const result = await musicSearch.search(keyword, 1, 5)
      const normalize = (s: string) =>
        String(s)
          .replace(/\s+/g, '')
          .toLowerCase()
          .replace(/[（(][^（）()]*[）)]/g, '')
      const targetName = normalize(name)
      const localSinger = normalize(singer)
      const hit = (result?.list ?? []).find((item: any) => {
        if (!item.songId || !targetName) return false
        const resultName = normalize(item.name)
        if (!resultName || resultName !== targetName) return false
        if (!localSinger) return true
        const resultSingers = String(item.singer ?? '')
          .split('、')
          .map((s: string) => normalize(s))
        return resultSingers.some((s: string) => s && localSinger.includes(s))
      })
      return hit ?? null
    } catch {
      return null
    }
  },

  async getSongIdByMid(songmid: string): Promise<number | null> {
    try {
      const requestObj = httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
        method: 'post',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; MSIE 9.0; Windows NT 6.1; WOW64; Trident/5.0)',
        },
        body: {
          comm: { ct: '19', cv: '1859', uin: '0' },
          req: {
            module: 'music.pf_song_detail_svr',
            method: 'get_song_detail_yqq',
            param: { song_type: 0, song_mid: songmid },
          },
        },
      })
      const { body } = await requestObj.promise
      if (!body || body.code !== 0 || body.req?.code !== 0) return null
      const trackInfo = body.req?.data?.track_info
      if (!trackInfo) return null
      const id = positiveWireId(trackInfo.id)
      if (
        !id ||
        ((trackInfo.songmid || trackInfo.mid) && (trackInfo.songmid || trackInfo.mid) !== songmid)
      )
        return null
      rememberQQTrackId(songmid, id)
      return id
    } catch {
      return null
    }
  },

  /**
   * Like/unlike a song
   * @param songMid Song mid
   * @param like true=like, false=unlike
   */
  async likeSong(songMid: string, like: boolean): Promise<boolean> {
    const snapshot = captureQQSession()
    if (!snapshot.cookie) throw new Error('未设置QQ音乐Cookie')
    const target = await this.resolveOwnedPlaylist(
      snapshot,
      (entry) => positiveWireId(entry.dirid) === 201
    )
    if (!target) throw new Error('未找到"我喜欢"歌单')
    await this.writeResolvedPlaylistTracks(like ? 'AddSonglist' : 'DelSonglist', target, snapshot, [
      songMid,
    ])

    return true
  },

  async favAlbum(albumId: number | string, isFav: boolean): Promise<any> {
    const snapshot = captureQQSession()
    const cookie = snapshot.cookie

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    const numericId = Number(albumId)
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error('专辑ID无效（QQ收藏专辑需要数字专辑ID）')
    }

    try {
      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.AlbumFavWrite',
          method: isFav ? 'FavAlbum' : 'CancelFavAlbum',
          param: { v_albumId: [numericId] },
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      const outerCode = body?.code
      const innerCode = body?.req_0?.code
      const data = body?.req_0?.data || {}
      const result = data.result
      const failedIds: number[] = data.v_failedAlbumId || []

      if (outerCode === 1000 || innerCode === 1000 || result === 1000 || result === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (outerCode !== undefined && outerCode !== 0) {
        throw new Error(`收藏专辑失败，服务端拒绝(外层code=${outerCode})`)
      }
      if (innerCode !== 0) {
        throw new Error(`收藏专辑失败(错误码: ${innerCode})`)
      }
      if (result !== undefined && result !== 0) {
        throw new Error(`收藏专辑失败，错误码: ${result}`)
      }
      if (failedIds.length) {
        throw new Error('收藏专辑失败：服务器未确认写入')
      }

      return { success: true, message: isFav ? '收藏成功' : '取消收藏成功' }
    } catch (error) {
      txLog.error(`album_fav_failed stage=api_request albumId=${numericId} isFav=${isFav}`)
      throw error
    }
  },

  async getFavAlbums(page = 1, num = 30, retryNum = 0): Promise<any> {
    return retryQQRead(retryNum, async (snapshot, attempt) => {
      const { cookie } = snapshot
      const euin = this.extractEuin(cookie)

      const param: Record<string, unknown> = {
        offset: (page - 1) * num,
        size: num,
      }
      if (euin) param.euin = euin

      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.AlbumFavRead',
          method: 'CgiGetAlbumFavInfo',
          param,
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_albums_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${attempt} maxAttempts=${QQ_READ_MAX_ATTEMPTS}`
        )
        throw new Error('获取收藏专辑失败')
      }

      const data = body.req_0?.data || {}
      const rawList = data.v_list || []
      const total = data.total || 0

      return {
        list: rawList.map((item: any) => ({
          id: item.id,
          mid: item.mid || item.albumMid || '',
          name: item.name || item.title || '',
          picUrl: item.mid
            ? `https://y.gtimg.cn/music/photo_new/T002R500x500M000${item.mid}.jpg`
            : '',
          artists: (item.v_singer || item.singers || []).map((s: any) => ({
            id: s.id ?? s.singerID ?? s.singerId,
            mid: s.mid ?? s.singerMid,
            name: s.name ?? s.singerName ?? '',
          })),
          publishTime: item.pubtime
            ? new Date(Number(item.pubtime) * 1000).toISOString().slice(0, 10)
            : item.time_public || '',
          size: pickSongCount(item),
          source: 'tx',
        })),
        total,
        page,
        pageSize: num,
        hasMore: data.hasmore === 1 || data.hasmore === true,
      }
    })
  },

  async favPlaylist(playlistId: number | string, isFav: boolean): Promise<any> {
    const snapshot = captureQQSession()
    const cookie = snapshot.cookie

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    const numericId = Number(playlistId)
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error('歌单ID无效（QQ收藏歌单需要数字 tid）')
    }

    try {
      const euin = this.extractEuin(cookie)
      const param: Record<string, unknown> = { v_playlistId: [numericId] }
      if (euin) param.uin = euin

      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.PlaylistFavWrite',
          method: isFav ? 'FavPlaylist' : 'CancelFavPlaylist',
          param,
        },
      }

      const body = await this.sendSignedRequest(payload, snapshot)

      const outerCode = body?.code
      const innerCode = body?.req_0?.code
      const data = body?.req_0?.data || {}
      const result = data.result
      const failedIds: number[] = data.v_failedPlaylistId || []

      if (outerCode === 1000 || innerCode === 1000 || result === 1000 || result === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (outerCode !== undefined && outerCode !== 0) {
        throw new Error(`${isFav ? '收藏' : '取消收藏'}歌单失败，服务端拒绝(外层code=${outerCode})`)
      }
      if (innerCode !== 0) {
        throw new Error(`${isFav ? '收藏' : '取消收藏'}歌单失败(错误码: ${innerCode})`)
      }
      if (result !== undefined && result !== 0) {
        throw new Error(`${isFav ? '收藏' : '取消收藏'}歌单失败，错误码: ${result}`)
      }
      if (failedIds.length) {
        throw new Error(`${isFav ? '收藏' : '取消收藏'}歌单失败：服务器未确认写入`)
      }

      return { success: true, message: isFav ? '收藏成功' : '已取消收藏' }
    } catch (error) {
      txLog.error(`playlist_fav_failed stage=api_request playlistId=${numericId} isFav=${isFav}`)
      throw error
    }
  },

  async getAllFavAlbums(): Promise<any[]> {
    const limit = 50
    const maxPages = 20
    let allAlbums: any[] = []
    let page = 1
    const snapshot = captureQQSession()
    while (page <= maxPages) {
      if (!isCurrentQQAccount(snapshot)) throw new QQAuthenticationError()
      const result = await this.getFavAlbums(page, limit)
      const list = result?.list || []
      allAlbums = allAlbums.concat(list)
      if (!result?.hasMore || list.length < limit) break
      page += 1
    }
    return allAlbums
  },
}
