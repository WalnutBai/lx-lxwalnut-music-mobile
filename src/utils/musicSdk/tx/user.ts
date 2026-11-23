/**
 * QQ Music user API module
 * Based on QQMusicApi-source project implementation
 * Used to fetch user playlists, collected playlists, collected music, etc.
 */

import { httpFetch } from '../../request'
import settingState from '@/store/setting/state'
import { zzcSign } from './utils/crypto'
import { log as errorLog } from '@/utils/log'
import { txLog } from '@/utils/txLog'
import { markCookieExpired } from '@/utils/hooks/useCookieGuard'
import { stringMd5 } from 'react-native-quick-md5'
import { extractAccountInfo } from '@/utils/accountInfo'
import {
  buildQQComm,
  createQQDevice,
  getQQQimei,
  parseQQCookieCredential,
  refreshQQCredential,
} from './login'
import musicSearch from './musicSearch'
import type { TxSearchFixInfo } from '@/utils/txSongMetaFix'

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
const pickSongCount = (source: any): number => {
  for (const key of SONG_COUNT_KEYS) {
    const value = Number(source?.[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}
const getCookieValue = (cookie: string, name: string) =>
  cookie.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))?.[1] || ''

const buildAuthComm = (cookie: string, base: Record<string, unknown> = {}) => {
  const credential = parseQQCookieCredential(cookie)
  const comm: Record<string, unknown> = { ct: 24, cv: 1800, ...base }
  if (credential) {
    comm.qq = String(credential.musicid)
    comm.authst = credential.musickey
    comm.tmeLoginType = credential.loginType
  }
  return comm
}

const hash33 = (value: string) => {
  let hash = 5381
  for (let index = 0; index < value.length; index++) hash += (hash << 5) + value.charCodeAt(index)
  return hash & 0x7fffffff
}

const TX_MUSIC_U_FCG = 'https://u.y.qq.com/cgi-bin/musics.fcg'

export default {
  /**
   * Extract uin from Cookie
   * Supports QQ login (uin=xxx) and WeChat login (wxUin=xxx or wxuin=xxx)
   */
  extractUin(cookie: string): string | null {
    if (!cookie) return null

    // QQ login: uin=xxx
    const uinMatch = cookie.match(/(?:^|;)\s*uin=(\d+|o[A-Za-z0-9_-]+)/)
    if (uinMatch) {
      return uinMatch[1]
    }

    // WeChat login: wxUin=xxx or wxuin=xxx
    const wxUinMatch = cookie.match(/(?:^|;)\s*(?:wxUin|wxuin)=(\d+|[A-Za-z0-9_-]+)/i)
    if (wxUinMatch) {
      return wxUinMatch[1]
    }

    // euin fallback
    const fakeUinMatch = cookie.match(/euin=([A-Za-z0-9_*]+)/)
    if (fakeUinMatch) {
      const realUinMatch = cookie.match(/(?:^|;)\s*uin=(\d+)/)
      if (realUinMatch) {
        return realUinMatch[1]
      }
      // WeChat euin might be usable directly
      return fakeUinMatch[1]
    }

    return null
  },

  /**
   * Get user info
   */
  async getUserInfo(retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        throw new Error('Cookie中未找到uin')
      }
      const musickey = getCookieValue(cookie, 'qqmusic_key') || getCookieValue(cookie, 'qm_keyst')
      const hasSkey = Boolean(getCookieValue(cookie, 'p_skey') || getCookieValue(cookie, 'skey'))
      if (musickey && !hasSkey) {
        void refreshQQCredential(cookie)
        return this.getUserInfoByMusickey(cookie, uin, musickey)
      }
      const skey =
        getCookieValue(cookie, 'p_skey') ||
        getCookieValue(cookie, 'skey') ||
        getCookieValue(cookie, 'qqmusic_key')
      const requestObj = httpFetch(
        `https://${TX_API_HOST}/rsc/fcgi-bin/fcg_get_profile_homepage.fcg`,
        {
          method: 'GET',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Referer: 'https://y.qq.com/',
            cookie,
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
            loginUin: uin,
            hostUin: '0',
            userid: uin,
            reqfrom: '1',
          },
        }
      )
      const { body, statusCode } = await requestObj.promise

      if (statusCode !== 200) {
        throw new Error('获取用户信息失败')
      }

      if (body.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }
      if (body.code !== 0) {
        throw new Error(body.message || `QQ音乐Cookie检查失败(${body.code})`)
      }

      const info = extractAccountInfo(body)
      const numericUin = uin.replace(/^o/, '')
      return {
        name: info.name || `QQ音乐用户 ${numericUin}`,
        avatar:
          info.avatar ||
          (/^\d+$/.test(numericUin) ? `https://q1.qlogo.cn/g?b=qq&nk=${numericUin}&s=640` : ''),
        uin,
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUserInfo(retryNum + 1)
      } else {
        throw error
      }
    }
  },

  async getUserInfoByMusickey(cookie: string, uin: string, musickey: string): Promise<any> {
    const numericUin = uin.replace(/^o/, '')
    const device = createQQDevice()
    const qimei = await getQQQimei(device)
    const credential = { musicid: Number(numericUin), musickey, loginType: 1 }
    const payload = {
      comm: buildQQComm(device, qimei, credential),
      req_0: { module: 'VipLogin.VipLoginInter', method: 'vip_login_base', param: {} },
    }
    const sign = await zzcSign(JSON.stringify(payload))
    const { body } = await httpFetch('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'post',
      params: { sign, _: String(Date.now()) },
      body: payload,
    }).promise
    const result = body?.req_0
    if (body?.code !== 0 || result?.code) {
      throw new Error(
        result?.msg || result?.message || `凭证校验失败(code=${result?.code ?? body?.code})`
      )
    }
    let name = `QQ音乐用户 ${numericUin}`
    let avatar = `https://q1.qlogo.cn/g?b=qq&nk=${numericUin}&s=640`
    try {
      const euin = this.extractEuin(cookie)
      const homepagePayload = {
        comm: buildQQComm(device, qimei, credential),
        req_0: {
          module: 'music.UnifiedHomepage.UnifiedHomepageSrv',
          method: 'GetHomepageHeader',
          param: { uin: euin || String(numericUin), IsQueryTabDetail: 1 },
        },
      }
      const homepageSign = await zzcSign(JSON.stringify(homepagePayload))
      const { body: homepageBody } = await httpFetch('https://u.y.qq.com/cgi-bin/musics.fcg', {
        method: 'post',
        params: { sign: homepageSign, _: String(Date.now()) },
        body: homepagePayload,
      }).promise
      const base = homepageBody?.req_0?.data?.Info?.BaseInfo
      if (homepageBody?.code !== 0 || homepageBody?.req_0?.code || !base?.Name) {
        txLog.warn(
          `user_profile_fetch_failed stage=api_response outerCode=${homepageBody?.code ?? 'none'} innerCode=${homepageBody?.req_0?.code ?? 'none'} hasName=${Boolean(base?.Name)} reason=unknown action=keep_default response=${JSON.stringify(homepageBody)?.slice(0, 500) ?? 'none'}`
        )
      }
      if (base?.Name) name = String(base.Name)
      if (base?.Avatar) avatar = String(base.Avatar)
    } catch (error) {
      txLog.warn(`user_profile_fetch_failed stage=api_request reason=unknown action=keep_default`)
    }

    return { name, avatar, uin }
  },

  /**
   * Get user-created playlists
   * Including self-created playlists and "My Favorites" collection
   */
  async getUserPlaylists(retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    const musickeyCred = parseQQCookieCredential(cookie)
    const hasSkey = Boolean(getCookieValue(cookie, 'skey') || getCookieValue(cookie, 'p_skey'))
    if (musickeyCred && !hasSkey) {
      return this.getCreatedPlaylists(retryNum)
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        throw new Error('Cookie中未找到uin')
      }

      const bodyData = `hostUin=0&hostuin=${uin}&sin=0&size=200&g_tk=5381&loginUin=${uin}&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0`

      const requestObj = httpFetch(`https://${TX_API_HOST}/rsc/fcgi-bin/fcg_user_created_diss`, {
        method: 'POST',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Referer: 'https://y.qq.com/portal/profile.html',
          Cookie: cookie,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: bodyData,
      })

      const { body } = await requestObj.promise

      if (body.code === 1000) {
        if (cookie)
          markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
        throw new Error('QQ音乐Cookie已过期，请重新获取')
      }

      let dissList = body.data?.diss_list || body.data?.disslist

      if (!dissList) {
        if (body.data?.hostname) {
          dissList = []
        } else {
          throw new Error('获取用户歌单失败')
        }
      }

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
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getUserPlaylists(retryNum + 1)
      } else {
        throw error
      }
    }
  },

  /**
   * Get playlist detail (including song list)
   */
  async getPlaylistDetail(disstid: string, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const bodyData = `type=1&utf8=1&disstid=${disstid}&loginUin=0&hostUin=0&format=json&inCharset=utf8`

      const requestObj = httpFetch(
        `https://${TX_API_HOST}/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg`,
        {
          method: 'POST',
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Referer: 'https://y.qq.com/n/yqq/playlist',
            Cookie: cookie,
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: bodyData,
        }
      )

      const { body } = await requestObj.promise

      if (!body.cdlist || !body.cdlist[0]) {
        throw new Error('获取歌单详情失败')
      }

      const playlist = body.cdlist[0]

      return {
        id: playlist.dissid || disstid,
        name: playlist.dissname || playlist.title || '未知歌单',
        cover: playlist.logo || playlist.cover || '',
        desc: playlist.desc || '',
        creator: {
          name: playlist.nick || playlist.creator?.name || '',
          avatar: playlist.creator?.avatar || '',
        },
        songs: (playlist.songlist || []).map((song: any) => ({
          id: song.songid || song.id,
          name: song.title || song.songname || song.name || '',
          artists: (song.singer || []).map((s: any) => ({
            id: s.id || '',
            name: s.name || '',
          })),
          album: {
            id: song.albumid || song.album?.id || '',
            name: song.albumname || song.album?.name || '',
          },
          strMediaMid: song.strMediaMid || song.media_mid || '',
          songmid: song.songmid || song.mid || '',
          interval: song.interval || 0,
        })),
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getPlaylistDetail(disstid, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  /**
   * Add songs to playlist
   * Using new zzc signed API
   */
  async addSongToPlaylist(
    listId: string,
    songMids: string[],
    retryNum = 0,
    songMeta?: Record<string, { name: string; singer: string }>
  ): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      txLog.error(`playlist_add_failed stage=validate reason=auth_failed`)
      throw new Error('未设置QQ音乐Cookie，请先在设置中配置QQ Cookie')
    }

    const invalidMids = songMids.filter((mid) => !mid)
    if (invalidMids.length > 0) {
      txLog.error(
        `playlist_add_failed stage=validate reason=invalid_param invalidCount=${invalidMids.length}`
      )
      throw new Error('部分歌曲 mid 为空')
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        txLog.error(`playlist_add_failed stage=extract_uin reason=parse_failed`)
        throw new Error('Cookie中未找到uin，请检查Cookie是否正确')
      }

      let dirid = 0
      let tid = parseInt(listId) || 0

      try {
        const playlists = await this.getUserPlaylists()
        const targetPlaylist = playlists.find(
          (p: any) => String(p.id) === String(listId) || String(p.tid) === String(listId)
        )
        if (targetPlaylist) {
          dirid = targetPlaylist.dirid || 0
          tid = targetPlaylist.tid || parseInt(listId) || 0
        } else {
          txLog.warn(
            `playlist_resolve_failed listId=${listId} reason=not_found action=use_default_dirid`
          )
        }
      } catch (err) {
        txLog.warn(`user_playlists_request_failed reason=unknown action=use_default_dirid`)
      }

      const songInfo: { songId: number; songType: number }[] = []
      const failedMids: string[] = []
      const failedReasons: Record<string, string> = {}
      const fixedSongs: Array<{ oldMid: string; fix: TxSearchFixInfo }> = []
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
      let dumpBudget = 3

      console.log(
        `[TX][batch_add] start | listId=${listId} total=${songMids.length}` +
          ` | mids=${JSON.stringify(songMids.slice(0, 20))}` +
          ` | ck=${cookie ? '有' : '无'} | dirid=${dirid} tid=${tid}`
      )

      const resolveOne = async (
        mid: string
      ): Promise<{
        mid: string
        ok: boolean
        songId?: number
        fix?: TxSearchFixInfo
        reason?: string
      }> => {
        try {
          if (/^\d+$/.test(mid.trim())) {
            return { mid, ok: true, songId: parseInt(mid) }
          }
          let songId = await this.getSongIdByMid(mid, dumpBudget > 0)
          if (!songId) {
            if (dumpBudget > 0) dumpBudget--
            await sleep(600)
            songId = await this.getSongIdByMid(mid, dumpBudget > 0)
          }
          if (songId) {
            console.log(`[TX][batch_add] mid=${mid} get_song_id_succeeded | songId=${songId}`)
            return { mid, ok: true, songId }
          }
          const meta = songMeta?.[mid]
          let fix: TxSearchFixInfo | null = null
          if (meta?.name) {
            fix = await this.searchSongIdByName(meta.name, meta.singer)
          }
          if (fix) {
            console.log(
              `[TX][batch_add] mid=${mid} search_fallback_succeeded | songId=${fix.songId} name=${meta?.name}`
            )
            return { mid, ok: true, songId: fix.songId, fix }
          }
          const reason = meta?.name
            ? 'mid无效且搜索兜底无精确匹配'
            : 'getSongIdByMid返回空(重试后仍无效)'
          console.log(
            `[TX][batch_add] mid=${mid} final_failed | reason=${reason} name=${meta?.name ?? 'no_meta'}`
          )
          return { mid, ok: false, reason }
        } catch (err: any) {
          console.log(`[TX][batch_add] mid=${mid} get_song_detail_error: ${err.message}`)
          return { mid, ok: false, reason: `error: ${err.message}` }
        }
      }

      const results = await Promise.all(songMids.map((mid) => resolveOne(mid)))
      for (const r of results) {
        if (r.ok && r.songId) {
          songInfo.push({ songId: r.songId, songType: 13 })
          if (r.fix) fixedSongs.push({ oldMid: r.mid, fix: r.fix })
        } else {
          failedMids.push(r.mid)
          failedReasons[r.mid] = r.reason ?? 'unknown'
        }
      }

      if (songInfo.length === 0) {
        console.error(
          `[TX][batch_add] no_valid_song_to_add | input=${songMids.length}` +
            ` | parsed=${songInfo.length} | failed=${failedMids.length}` +
            ` | failedMids=${JSON.stringify(failedMids)}` +
            ` | 失败原因=${JSON.stringify(failedReasons)}` +
            ` | dirid=${dirid} tid=${tid}`
        )
        throw new Error('没有有效的歌曲可以添加')
      }

      if (failedMids.length > 0) {
        txLog.warn(
          `song_id_resolve_failed reason=empty_result failedCount=${failedMids.length} successCount=${songInfo.length} action=skip`
        )
      }

      console.log(
        `[TX_BATCH_ADD] event=resolve_done | total=${songMids.length} resolved=${songInfo.length} failed=${failedMids.length}` +
          ` | failedMids=${JSON.stringify(failedMids)}`
      )

      const payload = {
        comm: {
          ct: 11,
          cv: 14090008,
          v: 14090008,
          chid: '10003505',
          tmeAppID: 'qqmusic',
        },
        req_0: {
          module: 'music.musicasset.PlaylistDetailWrite',
          method: 'AddSonglist',
          param: {
            dirId: dirid,
            tid: tid,
            bFmtUtf8: true,
            v_songInfo: songInfo,
          },
        },
      }

      console.log(
        `[TX_BATCH_ADD] event=write_request | dirid=${dirid} tid=${tid} songs=${songInfo.length} attempt=${retryNum + 1}`
      )
      const body = await this.sendSignedRequest(payload)

      const outerCode = body?.code
      const retCode = body?.req_0?.data?.retCode
      const resultDirId = body?.req_0?.data?.result?.dirId
      console.log(
        `[TX_BATCH_ADD] event=write_response | outerCode=${outerCode} retCode=${retCode} resultDirId=${resultDirId} submitted=${songInfo.length} | response=${JSON.stringify(body) ?? 'none'}`
      )
      if (outerCode === 1000 || retCode === 1000 || retCode === 1001) {
        console.error(
          `[TX_BATCH_ADD] event=write_rejected | reason=cookie_expired outerCode=${outerCode} retCode=${retCode}`
        )
        txLog.error(
          `playlist_add_failed stage=api_response reason=cookie_expired outerCode=${outerCode} retCode=${retCode} listId=${listId}`
        )
        errorLog.error(
          `ACCOUNT playlist_add_failed platform=tx reason=cookie_expired listId=${listId}`
        )
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }

      if (outerCode !== 0 && outerCode !== undefined) {
        const errorMsg = `添加歌曲失败，服务端拒绝(外层code=${outerCode})`
        console.error(
          `[TX_BATCH_ADD] event=write_rejected | reason=outer_code outerCode=${outerCode} retCode=${retCode}`
        )
        txLog.error(
          `playlist_add_failed stage=api_response reason=unknown code=${outerCode} retCode=${retCode} dirid=${dirid} listId=${listId} songMids=${JSON.stringify(songMids)} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx code=${outerCode} listId=${listId}`)
        throw new Error(`${errorMsg}，可能是Cookie已失效，请重新登录QQ音乐`)
      }

      if (retCode !== 0 && retCode !== undefined) {
        const errorMsg = body?.req_0?.data?.retMsg || `添加歌曲失败，错误码: ${retCode}`
        console.error(
          `[TX_BATCH_ADD] event=write_rejected | reason=ret_code retCode=${retCode} retMsg=${body?.req_0?.data?.retMsg ?? 'none'}`
        )
        txLog.error(
          `playlist_add_failed stage=api_response reason=unknown code=${retCode} dirid=${dirid} listId=${listId} songMids=${JSON.stringify(songMids)}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx code=${retCode} listId=${listId}`)
        throw new Error(`${errorMsg}，可能是Cookie已失效，请重新登录QQ音乐`)
      }

      if (retCode === undefined) {
        errorLog.error(
          `ACCOUNT playlist_add_failed platform=tx stage=parse reason=parse_failed listId=${listId}`
        )
        throw new Error('添加歌曲失败，可能是Cookie已失效，请重新登录QQ音乐')
      }

      if (!resultDirId) {
        console.error(
          `[TX_BATCH_ADD] event=write_rejected | reason=silent_reject_dirId_missing outerCode=${outerCode} retCode=${retCode}`
        )
        txLog.error(
          `playlist_add_failed stage=verify reason=unknown outerCode=${outerCode} retCode=${retCode} dirId=${resultDirId} listId=${listId} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
        )
        errorLog.error(
          `ACCOUNT playlist_add_failed platform=tx stage=verify reason=unknown listId=${listId}`
        )
        throw new Error('添加歌曲失败：服务器未确认写入，请稍后重试或重新登录')
      }

      console.log(
        `[TX_BATCH_ADD] event=write_ok | dirid=${resultDirId} submitted=${songInfo.length} failed=${failedMids.length}`
      )

      return {
        success: true,
        message: '添加成功',
        resolvedCount: songInfo.length,
        failedCount: failedMids.length,
        fixedSongs,
      }
    } catch (error: any) {
      console.error(
        `[TX_BATCH_ADD] event=batch_error | attempt=${retryNum + 1} err=${error?.message ?? 'unknown'}`
      )
      const isCookieExpired = /Cookie已过期|登录已过期|登录态失效/.test(error?.message || '')
      if (isCookieExpired) {
        errorLog.error(
          `ACCOUNT playlist_add_failed platform=tx stage=cookie_expired reason=cookie_expired listId=${listId}`
        )
        throw error
      }

      txLog.error(
        `playlist_add_failed stage=api_request reason=unknown listId=${listId} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(
        `ACCOUNT playlist_add_failed platform=tx stage=api_request reason=unknown listId=${listId}`
      )

      if (retryNum < maxRetries) {
        txLog.warn(`playlist_add_retry attempt=${retryNum + 1} maxAttempts=3 reason=unknown`)
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.addSongToPlaylist(listId, songMids, retryNum + 1, songMeta)
      } else {
        txLog.error(
          `playlist_add_failed attempt=${retryNum + 1} maxAttempts=3 stage=retry_exhausted reason=unknown`
        )
        errorLog.error(
          `ACCOUNT playlist_add_failed platform=tx stage=retry_exhausted reason=unknown listId=${listId}`
        )
        throw error
      }
    }
  },

  /**
   * Get "My Favorites" collected music
   */
  async getFavoritesMusic(page = 1, pageSize = 30, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        throw new Error('Cookie中未找到uin')
      }

      const playlists = await this.getUserPlaylists()
      const favoritesPlaylist = playlists.find((p: any) => p.isFavorites)

      if (!favoritesPlaylist) {
        return {
          list: [],
          total: 0,
          page,
          pageSize,
          hasMore: false,
        }
      }

      const detail = await this.getPlaylistDetail(favoritesPlaylist.id)

      const startIndex = (page - 1) * pageSize
      const endIndex = startIndex + pageSize
      const pagedList = detail.songs.slice(startIndex, endIndex)

      return {
        list: pagedList,
        total: detail.songs.length,
        page,
        pageSize,
        hasMore: endIndex < detail.songs.length,
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getFavoritesMusic(page, pageSize, retryNum + 1)
      } else {
        throw error
      }
    }
  },

  /**
   * Extract euin (encrypted UIN) from Cookie
   */
  extractEuin(cookie: string): string | null {
    if (!cookie) return null
    const euinMatch = cookie.match(/euin=([^;]+)/)
    return euinMatch ? euinMatch[1] : null
  },

  /**
   * Send signed request
   */
  async sendSignedRequest(payload: any): Promise<any> {
    const cookie = settingState.setting['common.tx_cookie']
    const signedPayload = { ...payload, comm: buildAuthComm(cookie, payload?.comm || {}) }
    const module = payload?.req_0?.module || ''
    const method = payload?.req_0?.method || ''
    const param = payload?.req_0?.param || {}
    const sign = await zzcSign(JSON.stringify(signedPayload))

    const requestObj = httpFetch(`${TX_MUSIC_U_FCG}?sign=${sign}`, {
      method: 'POST',
      headers: {
        'User-Agent': 'QQMusic 14090508(android 12)',
        Referer: 'https://y.qq.com/',
        Cookie: cookie,
      },
      body: signedPayload,
    })

    const { body, statusCode } = await requestObj.promise

    const outerCode = body?.code
    const innerCode = body?.req_0?.code
    const failed =
      statusCode !== 200 || (outerCode !== undefined && outerCode !== 0) || Boolean(innerCode)
    if (failed) {
      txLog.error(
        `request_failed module=${module} method=${method} stage=api_response statusCode=${statusCode} outerCode=${outerCode ?? 'none'} innerCode=${innerCode ?? 'none'} param=${JSON.stringify(param).slice(0, 500)} hasMusickey=${Boolean(parseQQCookieCredential(cookie)?.musickey)} reason=${statusCode !== 200 ? (statusCode >= 500 ? 'http_status_5xx' : 'http_status_4xx') : 'unknown'} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
      )
    }

    if (statusCode !== 200) {
      throw new Error(`HTTP请求失败，状态码: ${statusCode}`)
    }

    if (body.code === 1000 || (body as any)?.req_0?.code === 1000) {
      if (cookie)
        markCookieExpired('tx', stringMd5(cookie), 'QQ音乐 Cookie 已过期或未设置，请前往设置更新')
      throw new Error('QQ音乐Cookie已过期，请重新获取')
    }

    return body
  },

  /**
   * Get user-created playlists (using new API)
   */
  async getCreatedPlaylists(retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        txLog.warn(
          `user_playlists_request_failed stage=extract_uin reason=parse_failed hasUin=${cookie.includes('uin=')} hasQqmusicUin=${cookie.includes('qqmusic_uin=')} attempt=${retryNum + 1} maxAttempts=3`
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

      const body = await this.sendSignedRequest(payload)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_playlists_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} reason=unknown attempt=${retryNum + 1} maxAttempts=3`
        )
        throw new Error('获取用户自建歌单失败')
      }

      const playlists = body.req_0?.data?.v_playlist || []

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
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getCreatedPlaylists(retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Get user's favorited songs (My Favorites)
   */
  async getFavSongs(page = 1, pageSize = 30, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const euin = this.extractEuin(cookie)

      const param: Record<string, unknown> = {
        disstid: 0,
        dirid: 201,
        tag: true,
        song_begin: (page - 1) * pageSize,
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

      const body = await this.sendSignedRequest(payload)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_songs_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${retryNum + 1} maxAttempts=3`
        )
        throw new Error('获取收藏歌曲失败')
      }

      const data = body.req_0?.data || {}
      const songs = data.songlist || []
      const total = pickSongCount(data.dirinfo)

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
        page,
        pageSize,
        hasMore: page * pageSize < total,
        dirInfo: {
          id: data.dirinfo?.id,
          name: data.dirinfo?.title,
          songCount: pickSongCount(data.dirinfo),
        },
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getFavSongs(page, pageSize, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Get user's collected playlists
   */
  async getFavPlaylists(page = 1, pageSize = 30, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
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

      const body = await this.sendSignedRequest(payload)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_playlists_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${retryNum + 1} maxAttempts=3`
        )
        throw new Error('获取收藏歌单失败')
      }

      const data = body.req_0?.data || {}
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
        hasMore: data.hasmore === 1,
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getFavPlaylists(page, pageSize, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Remove songs from playlist
   * @param listId Playlist ID
   * @param songMids Song mid list
   */
  async removeSongFromPlaylist(listId: string, songMids: string[], retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
      const uin = this.extractUin(cookie)
      if (!uin) {
        throw new Error('Cookie中未找到uin')
      }

      let dirid = 0
      let tid = parseInt(listId) || 0

      try {
        const playlists = await this.getUserPlaylists()
        const targetPlaylist = playlists.find(
          (p: any) => String(p.id) === String(listId) || String(p.tid) === String(listId)
        )
        if (targetPlaylist) {
          dirid = targetPlaylist.dirid || 0
          tid = targetPlaylist.tid || parseInt(listId) || 0
        }
      } catch (err) {
        txLog.warn(`user_playlists_request_failed reason=unknown action=use_default_dirid`)
      }

      const songInfo: { songId: number; songType: number }[] = []
      const failedMids: string[] = []

      for (const mid of songMids) {
        try {
          if (/^\d+$/.test(mid.trim())) {
            const parsedId = parseInt(mid)
            songInfo.push({ songId: parsedId, songType: 13 })
          } else {
            const songId = await this.getSongIdByMid(mid)
            if (songId) {
              songInfo.push({ songId, songType: 13 })
            } else {
              failedMids.push(mid)
            }
          }
        } catch (err: any) {
          txLog.error(`song_detail_fetch_failed musicId=${mid} stage=api_request reason=unknown`)
          failedMids.push(mid)
        }
      }

      if (songInfo.length === 0) {
        throw new Error('没有有效的歌曲可以删除')
      }

      const payload = {
        comm: { ct: 24, cv: 1800 },
        req_0: {
          module: 'music.musicasset.PlaylistDetailWrite',
          method: 'DelSonglist',
          param: {
            dirId: dirid,
            tid: tid,
            bFmtUtf8: true,
            v_songInfo: songInfo,
          },
        },
      }

      const body = await this.sendSignedRequest(payload)

      const outerCode = body?.code
      const retCode = body?.req_0?.data?.retCode
      if (outerCode === 1000 || retCode === 1000 || retCode === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (outerCode !== 0 && outerCode !== undefined) {
        txLog.error(
          `playlist_remove_failed stage=api_response reason=unknown code=${outerCode} retCode=${retCode} dirid=${dirid} listId=${listId} songMids=${JSON.stringify(songMids)} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
        )
        throw new Error(`删除歌曲失败，服务端拒绝(外层code=${outerCode})，可能是Cookie已失效`)
      }
      if (retCode !== 0) {
        throw new Error(
          `${body?.req_0?.data?.retMsg || `删除歌曲失败，错误码: ${retCode}`}，可能是Cookie已失效，请重新登录QQ音乐`
        )
      }

      return {
        success: true,
        message: '删除成功',
        removedCount: songInfo.length,
        failedCount: failedMids.length,
      }
    } catch (error: any) {
      txLog.error(
        `playlist_remove_failed stage=api_request reason=unknown listId=${listId} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(
        `ACCOUNT playlist_remove_failed platform=tx stage=api_request reason=unknown listId=${listId}`
      )

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.removeSongFromPlaylist(listId, songMids, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Delete playlist
   */
  async deletePlaylist(dirid: number, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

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

      const body = await this.sendSignedRequest(payload)

      const retCode = body?.req_0?.data?.retCode
      if (retCode === 1000 || retCode === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (retCode !== 0) {
        const retMsg = body?.req_0?.data?.retMsg
        if (retCode === undefined || retCode === null) {
          throw new Error('删除歌单失败，Cookie无效或已过期，请重新登录QQ音乐')
        }
        throw new Error(
          `${retMsg || `删除歌单失败，错误码: ${retCode}`}，可能是Cookie已失效，请重新登录QQ音乐`
        )
      }

      return {
        success: true,
        message: '删除成功',
        dirid: body?.req_0?.data?.dirid,
      }
    } catch (error: any) {
      txLog.error(
        `playlist_delete_failed stage=api_request reason=unknown dirid=${dirid} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(
        `ACCOUNT playlist_delete_failed platform=tx stage=api_request reason=unknown dirid=${dirid}`
      )

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.deletePlaylist(dirid, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Create playlist
   * @param name Playlist name
   */
  async createPlaylist(name: string, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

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

      const body = await this.sendSignedRequest(payload)

      const retCode = body?.req_0?.data?.retCode
      if (retCode === 1000 || retCode === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (retCode !== 0) {
        throw new Error(
          `${body?.req_0?.data?.retMsg || `创建歌单失败，错误码: ${retCode}`}，可能是Cookie已失效，请重新登录QQ音乐`
        )
      }

      const newDirid = body?.req_0?.data?.dirid

      return {
        success: true,
        message: '创建成功',
        dirid: newDirid,
        name: name,
      }
    } catch (error: any) {
      txLog.error(
        `playlist_create_failed stage=api_request reason=unknown name="${name}" attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(`ACCOUNT playlist_create_failed platform=tx stage=api_request reason=unknown`)

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.createPlaylist(name, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * Get "My Favorites" playlist ID
   */
  async getLikedListId(): Promise<string | null> {
    try {
      const playlists = await this.getUserPlaylists()
      const likedList = playlists.find((p: any) => p.dirid === 201 || p.isFavorites)
      return likedList ? String(likedList.id || likedList.tid) : null
    } catch (error: any) {
      txLog.error(`user_liked_list_fetch_failed stage=api_request reason=unknown`)
      return null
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
      if (hit) return hit
      const candidates = (result?.list ?? [])
        .slice(0, 3)
        .map((s: any) => `${s.name}-${s.singer}-${s.songId}`)
      console.log(
        `[TX][batch_add] search_fallback_no_exact_match | keyword=${keyword} candidates=${JSON.stringify(candidates)}`
      )
      return null
    } catch (err: any) {
      console.log(`[TX][batch_add] search_fallback_error | name=${name} err=${err?.message}`)
      return null
    }
  },

  async getSongIdByMid(songmid: string, dumpDetail = false): Promise<number | null> {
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
      if (!body || body.code !== 0 || body.req?.code !== 0) {
        console.log(
          `[TX][batch_add] get_song_id_by_mid_api_error | mid=${songmid} | code=${body?.code} reqCode=${body?.req?.code}`
        )
        return null
      }
      const trackInfo = body.req?.data?.track_info
      if (!trackInfo) {
        console.log(`[TX][batch_add] get_song_id_by_mid no_track_info | mid=${songmid}`)
        return null
      }
      const songId = trackInfo.id
      if (!songId || songId === 0) {
        if (dumpDetail) {
          console.log(
            `[TX][batch_add] id_zero_detail_snapshot | mid=${songmid} | trackInfo=${JSON.stringify(trackInfo)}`
          )
        }
        console.log(
          `[TX][batch_add] get_song_id_by_mid songId_invalid | mid=${songmid} | songId=${songId}`
        )
        return null
      }
      return songId
    } catch (error: any) {
      console.log(`[TX][batch_add] get_song_id_by_mid error | mid=${songmid} | ${error.message}`)
      return null
    }
  },

  /**
   * Like/unlike a song
   * @param songMid Song mid
   * @param like true=like, false=unlike
   */
  async likeSong(songMid: string, like: boolean): Promise<boolean> {
    const likedListId = await this.getLikedListId()
    if (!likedListId) {
      throw new Error('未找到"我喜欢"歌单，可能是Cookie已失效，请重新登录QQ音乐')
    }

    if (like) {
      await this.addSongToPlaylist(likedListId, [songMid])
    } else {
      await this.removeSongFromPlaylist(likedListId, [songMid])
    }

    return true
  },

  async favAlbum(albumId: number | string, isFav: boolean, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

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

      const body = await this.sendSignedRequest(payload)

      const outerCode = body?.code
      const innerCode = body?.req_0?.code
      const data = body?.req_0?.data || {}
      const result = data.result
      const failedIds: number[] = data.v_failedAlbumId || []

      if (outerCode === 1000 || innerCode === 1000 || result === 1000 || result === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (outerCode !== undefined && outerCode !== 0) {
        throw new Error(`收藏专辑失败，服务端拒绝(外层code=${outerCode})，可能是Cookie已失效`)
      }
      if (innerCode !== undefined && innerCode !== 0) {
        throw new Error(`收藏专辑失败(错误码: ${innerCode})，可能是Cookie已失效`)
      }
      if (result !== undefined && result !== 0) {
        throw new Error(data.retMsg || `收藏专辑失败，错误码: ${result}`)
      }
      if (failedIds.length) {
        throw new Error('收藏专辑失败：服务器未确认写入')
      }

      return { success: true, message: isFav ? '收藏成功' : '取消收藏成功' }
    } catch (error: any) {
      txLog.error(
        `album_fav_failed stage=api_request reason=unknown albumId=${numericId} isFav=${isFav} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(
        `ACCOUNT album_fav_failed platform=tx stage=api_request reason=unknown albumId=${numericId}`
      )

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.favAlbum(albumId, isFav, retryNum + 1)
      }
      throw error
    }
  },

  async getFavAlbums(page = 1, num = 30, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

    if (!cookie) {
      throw new Error('未设置QQ音乐Cookie')
    }

    try {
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

      const body = await this.sendSignedRequest(payload)

      if (body.code !== 0 || body.req_0?.code !== 0) {
        txLog.warn(
          `user_fav_albums_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${retryNum + 1} maxAttempts=3`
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
        hasMore: data.hasmore === 1,
      }
    } catch (error: any) {
      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.getFavAlbums(page, num, retryNum + 1)
      }
      throw error
    }
  },

  async favPlaylist(playlistId: number | string, isFav: boolean, retryNum = 0): Promise<any> {
    const maxRetries = 3
    const retryDelay = 200
    const cookie = settingState.setting['common.tx_cookie']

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

      const body = await this.sendSignedRequest(payload)

      const outerCode = body?.code
      const innerCode = body?.req_0?.code
      const data = body?.req_0?.data || {}
      const result = data.result
      const failedIds: number[] = data.v_failedPlaylistId || []

      if (outerCode === 1000 || innerCode === 1000 || result === 1000 || result === 1001) {
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }
      if (outerCode !== undefined && outerCode !== 0) {
        throw new Error(
          `${isFav ? '收藏' : '取消收藏'}歌单失败，服务端拒绝(外层code=${outerCode})，可能是Cookie已失效`
        )
      }
      if (innerCode !== undefined && innerCode !== 0) {
        throw new Error(
          `${isFav ? '收藏' : '取消收藏'}歌单失败(错误码: ${innerCode})，可能是Cookie已失效`
        )
      }
      if (result !== undefined && result !== 0) {
        throw new Error(data.retMsg || `${isFav ? '收藏' : '取消收藏'}歌单失败，错误码: ${result}`)
      }
      if (failedIds.length) {
        throw new Error(`${isFav ? '收藏' : '取消收藏'}歌单失败：服务器未确认写入`)
      }

      return { success: true, message: isFav ? '收藏成功' : '已取消收藏' }
    } catch (error: any) {
      txLog.error(
        `playlist_fav_failed stage=api_request reason=unknown playlistId=${numericId} isFav=${isFav} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(
        `ACCOUNT playlist_fav_failed platform=tx stage=api_request reason=unknown playlistId=${numericId}`
      )

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.favPlaylist(playlistId, isFav, retryNum + 1)
      }
      throw error
    }
  },

  async getAllFavAlbums(): Promise<any[]> {
    const limit = 50
    const maxPages = 20
    let allAlbums: any[] = []
    let page = 1
    while (page <= maxPages) {
      const result = await this.getFavAlbums(page, limit)
      const list = result?.list || []
      allAlbums = allAlbums.concat(list)
      if (!result?.hasMore || list.length < limit) break
      page += 1
    }
    return allAlbums
  },
}
