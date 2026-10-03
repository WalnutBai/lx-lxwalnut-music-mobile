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
import { buildQQComm, createQQDevice, getQQQimei, parseQQCookieCredential, refreshQQCredential } from './login'
import musicSearch from './musicSearch'
import type { TxSearchFixInfo } from '@/utils/txSongMetaFix'

const TX_API_HOST = 'c.y.qq.com'
const getCookieValue = (cookie: string, name: string) =>
  cookie.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))?.[1] || ''

/**
 * 构建 musicu.fcg 请求的 comm，自动附带 musickey 登录态（如果 Cookie 里有）。
 * skey 体系（网页登录）没有 qqmusic_key 时，保持原 comm 不变，走老接口逻辑。
 */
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

// 手机号登录是否无 skey（musickey 体系）。

/**
 * euin（加密 uin）取值注意 —— 改前必读的实测结论：
 *
 * - 手机号登录返回的 `encryptUin` 被服务端打码（形如 `owSloKCsow4zov**`），
 *   **但打码值本身就是可用值**，服务端认它，绝不能因为含 `*` 就丢弃。
 * - 收藏歌单 `CgiGetPlaylistFavInfo` 的 `uin`：传 euin 可以；传明文 musicid 或省略都返回 code 80050。
 * - 我喜欢 `CgiGetDiss(dirid=201)`：传不传 `enc_host_uin` 都可以（comm 里的 qq/authst 已能识别用户）。
 * - 主页 `GetHomepageHeader`：`uin` 传 euin 或明文 musicid 都可以，
 *   但 comm 的 `ct/cv` 必须是 App 平台版本号（11/14090008），用 24/1800 会 code 10000 且 Name 为空。
 *
 * 因此取值统一用 `this.extractEuin(cookie)` 后判非空即可，不要再加「含 * 即无效」之类的过滤。
 */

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
    const musickey =
      getCookieValue(cookie, 'qqmusic_key') || getCookieValue(cookie, 'qm_keyst')
    const hasSkey = Boolean(getCookieValue(cookie, 'p_skey') || getCookieValue(cookie, 'skey'))
    // 手机号登录：凭证是 musickey（musicu.fcg 体系），没有 skey，走新接口校验
    if (musickey && !hasSkey) {
      // 票据自动续期（24h 节流，内部处理跳过逻辑）：启动账号校验成功后顺带续期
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

  /**
   * 手机号登录（musickey 凭证）的用户信息校验。
   * 手机号登录走 musicu.fcg 体系（musicid/musickey），不能用 QQ 空间的 fcg_get_profile_homepage（skey 体系）校验。
   * 这里用 musicu.fcg 的 VipLogin.VipLoginInter/vip_login_base 验证凭证有效性（code=0 即有效），
   * 昵称/头像用 uin 生成默认值。
   */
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
    // 顺带取真实昵称/头像（GetHomepageHeader 返回 Info.BaseInfo.Name / Avatar）。
    // ⚠️ 这个接口必须用 **App 平台版本号** comm（ct=11/cv=14090008，即 buildQQComm 的值）。
    //    用 sendSignedRequest 的精简 comm（ct=24/cv=1800）会被服务端拒：code=10000 且 Name 为空字符串
    //    （2026-09-11 实测：ct24/cv1800 → 10000；ct11/cv14090008 → 正常返回昵称）。
    //    tmeLoginType 传 1/2/省略都行；推荐 feed 等接口不受影响，只有主页服务这么挑。
    // 取不到不影响凭证校验，所以单独 try 包住。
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

    // musickey 体系（手机号登录）没有 skey，走不了 fcg_user_created_diss 老接口，
    // 直接转调走 musicu.fcg 的 getCreatedPlaylists（comm 注入 qq/authst/tmeLoginType）。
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
          songCount: diss.song_cnt || diss.songCount || 0,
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
      txLog.error(`playlist_add_failed stage=validate reason=invalid_param invalidCount=${invalidMids.length}`)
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
          txLog.warn(`playlist_resolve_failed listId=${listId} reason=not_found action=use_default_dirid`)
        }
      } catch (err) {
        txLog.warn(`user_playlists_request_failed reason=unknown action=use_default_dirid`)
      }

      const songInfo: { songId: number; songType: number }[] = []
      const failedMids: string[] = []
      const failedReasons: Record<string, string> = {}
      // 搜索兜底命中时收集的新身份（旧 mid → 曲库现行 songId/mid），供 UI 层回写本地歌单
      const fixedSongs: Array<{ oldMid: string; fix: TxSearchFixInfo }> = []
      // 2026-10-03 用户拍板：解析阶段全并发——全部 mid 一次性同时发出，不再逐首串行 + 150ms 节流。
      // 依据：2026-10-02/03 实测失败全部为死 mid（成败与 mid 死活强相关、与请求频率无关），无限流约束。
      // 仅保留死 mid 重试前的 600ms 间隔（排除突发降级）。
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
      let dumpBudget = 3

      // 诊断日志（console 直出，电脑端 Metro 终端可见，不依赖软件内日志开关）
      console.log(
        `[TX_BATCH_ADD] 开始 | listId=${listId} 共 ${songMids.length} 首` +
          ` | mids=${JSON.stringify(songMids.slice(0, 20))}` +
          ` | ck=${cookie ? '有' : '无'} | dirid=${dirid} tid=${tid}`
      )

      const resolveOne = async (
        mid: string
      ): Promise<{ mid: string; ok: boolean; songId?: number; fix?: TxSearchFixInfo; reason?: string }> => {
        try {
          if (/^\d+$/.test(mid.trim())) {
            return { mid, ok: true, songId: parseInt(mid) }
          }
          // 非数字 mid（QQ 歌曲 mid，如 002SYy9J47BRU2）：直接反查数字 songId 加到歌单。
          // 历史根因：旧逻辑 getMusicInfo 无 media_mid 返回 null 后走必失败的 searchSong，
          // 导致"详情存在但无 media_mid"的歌一律误报；加歌单只需要 track_info.id（数字 songId）。
          let songId = await this.getSongIdByMid(mid, dumpBudget > 0)
          if (!songId) {
            if (dumpBudget > 0) dumpBudget--
            // id=0/空：延迟后重试一次，排除突发限流降级
            await sleep(600)
            songId = await this.getSongIdByMid(mid, dumpBudget > 0)
          }
          if (songId) {
            console.log(`[TX_BATCH_ADD] mid=${mid} 取 songId 成功 | songId=${songId}`)
            return { mid, ok: true, songId }
          }
          // mid 反查失败：死 mid（QQ 下架重上架换 ID 型）。用本地歌单现成的歌名+歌手搜索兜底。
          const meta = songMeta?.[mid]
          let fix: TxSearchFixInfo | null = null
          if (meta?.name) {
            fix = await this.searchSongIdByName(meta.name, meta.singer)
          }
          if (fix) {
            console.log(`[TX_BATCH_ADD] mid=${mid} 搜索兜底成功 | songId=${fix.songId} name=${meta?.name}`)
            return { mid, ok: true, songId: fix.songId, fix }
          }
          const reason = meta?.name ? 'mid无效且搜索兜底无精确匹配' : 'getSongIdByMid返回空(重试后仍无效)'
          console.log(`[TX_BATCH_ADD] mid=${mid} 最终失败 | reason=${reason} name=${meta?.name ?? '无meta'}`)
          return { mid, ok: false, reason }
        } catch (err: any) {
          console.log(`[TX_BATCH_ADD] mid=${mid} 获取歌曲详情异常: ${err.message}`)
          return { mid, ok: false, reason: `异常: ${err.message}` }
        }
      }

      // 全并发：所有 mid 一次性同时发出（500 首 = 500 条请求同时起飞），Promise.all 等全部返回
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
        // 触发条件：所有 mid 都没能解析出 songId（songInfo 为空）才弹“没有有效的歌曲可以添加”
        console.error(
          `[TX_BATCH_ADD] 触发"没有有效的歌曲可以添加" | 入参 ${songMids.length} 首` +
            ` | 成功解析 ${songInfo.length} 首 | 失败 ${failedMids.length} 首` +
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

      // ⚠️ 写接口 comm 要求与读接口不同（2026-09-11 实测，songlist AddSonglist 为探针）：
      // - 必须 ct=11 / cv=14090008（ct24/cv1800 一律 code 80105 静默拒绝）
      // - 必须 tmeAppID:'qqmusic'（缺失即 80105）
      // - v/chid 可选；QIMEI/设备指纹等完全不需要
      // - 认证三元组 qq/authst/tmeLoginType 由 sendSignedRequest 注入
      // 失败形态有两种：裸 comm → {"code":1000}；精简 comm → {"code":80105, data.retCode:0, dirId:0}
      // —— 后者 retCode=0 会伪装成成功，所以下方成功判定必须同时校验外层 code 与 dirId。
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

      console.log(`[TX_BATCH_ADD] event=write_request | dirid=${dirid} tid=${tid} songs=${songInfo.length} attempt=${retryNum + 1}`)
      const body = await this.sendSignedRequest(payload)

      const outerCode = body?.code
      const retCode = body?.req_0?.data?.retCode
      const resultDirId = body?.req_0?.data?.result?.dirId
      console.log(
        `[TX_BATCH_ADD] event=write_response | outerCode=${outerCode} retCode=${retCode} resultDirId=${resultDirId} submitted=${songInfo.length} | response=${JSON.stringify(body) ?? 'none'}`
      )
      if (outerCode === 1000 || retCode === 1000 || retCode === 1001) {
        console.error(`[TX_BATCH_ADD] event=write_rejected | reason=cookie_expired outerCode=${outerCode} retCode=${retCode}`)
        txLog.error(
          `playlist_add_failed stage=api_response reason=cookie_expired outerCode=${outerCode} retCode=${retCode} listId=${listId}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx reason=cookie_expired listId=${listId}`)
        throw new Error('QQ音乐登录已过期，请重新登录QQ音乐')
      }

      if (outerCode !== 0 && outerCode !== undefined) {
        const errorMsg = `添加歌曲失败，服务端拒绝(外层code=${outerCode})`
        console.error(`[TX_BATCH_ADD] event=write_rejected | reason=outer_code outerCode=${outerCode} retCode=${retCode}`)
        txLog.error(
          `playlist_add_failed stage=api_response reason=unknown code=${outerCode} retCode=${retCode} dirid=${dirid} listId=${listId} songMids=${JSON.stringify(songMids)} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx code=${outerCode} listId=${listId}`)
        throw new Error(`${errorMsg}，可能是Cookie已失效，请重新登录QQ音乐`)
      }

      if (retCode !== 0 && retCode !== undefined) {
        const errorMsg = body?.req_0?.data?.retMsg || `添加歌曲失败，错误码: ${retCode}`
        console.error(`[TX_BATCH_ADD] event=write_rejected | reason=ret_code retCode=${retCode} retMsg=${body?.req_0?.data?.retMsg ?? 'none'}`)
        txLog.error(
          `playlist_add_failed stage=api_response reason=unknown code=${retCode} dirid=${dirid} listId=${listId} songMids=${JSON.stringify(songMids)}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx code=${retCode} listId=${listId}`)
        throw new Error(`${errorMsg}，可能是Cookie已失效，请重新登录QQ音乐`)
      }

      if (retCode === undefined) {
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx stage=parse reason=parse_failed listId=${listId}`)
        throw new Error('添加歌曲失败，可能是Cookie已失效，请重新登录QQ音乐')
      }

      // ⚠️ retCode=0 不代表写成功：静默拒绝形态是 code=80105 + retCode=0 + dirId=0。
      // 必须确认服务端回传了真实 dirId 才算成功，否则 UI 会「提示成功但歌没进列表」。
      if (!resultDirId) {
        console.error(`[TX_BATCH_ADD] event=write_rejected | reason=silent_reject_dirId_missing outerCode=${outerCode} retCode=${retCode}`)
        txLog.error(
          `playlist_add_failed stage=verify reason=unknown outerCode=${outerCode} retCode=${retCode} dirId=${resultDirId} listId=${listId} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx stage=verify reason=unknown listId=${listId}`)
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
      console.error(`[TX_BATCH_ADD] event=batch_error | attempt=${retryNum + 1} err=${error?.message ?? 'unknown'}`)
      // Cookie 失效类错误由 sendSignedRequest 统一标记并抛出，无需重试（重试必然继续失败），
      // 直接透传清晰错误，避免误导性的 api_request / retry_exhausted 日志刷屏。
      const isCookieExpired = /Cookie已过期|登录已过期|登录态失效/.test(error?.message || '')
      if (isCookieExpired) {
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx stage=cookie_expired reason=cookie_expired listId=${listId}`)
        throw error
      }

      txLog.error(
        `playlist_add_failed stage=api_request reason=unknown listId=${listId} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(`ACCOUNT playlist_add_failed platform=tx stage=api_request reason=unknown listId=${listId}`)

      if (retryNum < maxRetries) {
        txLog.warn(`playlist_add_retry attempt=${retryNum + 1} maxAttempts=3 reason=unknown`)
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.addSongToPlaylist(listId, songMids, retryNum + 1, songMeta)
      } else {
        txLog.error(
          `playlist_add_failed attempt=${retryNum + 1} maxAttempts=3 stage=retry_exhausted reason=unknown`
        )
        errorLog.error(`ACCOUNT playlist_add_failed platform=tx stage=retry_exhausted reason=unknown listId=${listId}`)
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
    // musickey 体系（手机号登录）：登录态由 comm 里的 qq/authst/tmeLoginType 承载。
    // 之前 comm 只写 {ct, cv}，导致服务端识别不到登录态，收藏歌曲/收藏歌单/自建歌单全部拿不到。
    // 用副本注入，避免污染调用方传入的 payload 对象。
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

    // 只在失败时输出，且把「请求 + 响应」一次打全 —— 用户可从软件内「日志」页直接复制这段反馈。
    const outerCode = body?.code
    const innerCode = body?.req_0?.code
    const failed =
      statusCode !== 200 ||
      (outerCode !== undefined && outerCode !== 0) ||
      Boolean(innerCode)
    if (failed) {
      txLog.error(
        `request_failed module=${module} method=${method} stage=api_response statusCode=${statusCode} outerCode=${outerCode ?? 'none'} innerCode=${innerCode ?? 'none'} param=${JSON.stringify(param).slice(0, 500)} hasMusickey=${Boolean(parseQQCookieCredential(cookie)?.musickey)} reason=${statusCode !== 200 ? (statusCode >= 500 ? 'http_status_5xx' : 'http_status_4xx') : 'unknown'} response=${JSON.stringify(body)?.slice(0, 500) ?? 'none'}`
      )
    }

    if (statusCode !== 200) {
      throw new Error(`HTTP请求失败，状态码: ${statusCode}`)
    }

    // ⚠️ 登录态失效判定必须同时覆盖「外层 code」与「req_0.code」两层：
    // - skey 体系在登录失效时外层 body.code 直接回 1000；
    // - musickey 体系的写接口（如 AddSonglist）登录失效时外层 code=0、失效码藏在 req_0.code=1000，
    //   之前只判外层导致「设置显示有效、写操作却 1000 失败」的矛盾。
    // 在此统一标记失效并抛清晰错误，所有经 sendSignedRequest 的读/写接口不再漏判。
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
        // 完整的请求与响应已由 sendSignedRequest 在失败时打出，这里只补一句语义说明。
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
        songCount: p.songNum || 0,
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
      // 直接取 Cookie 里的 euin（打码值也可用，见文件顶部 euin 实测注释）。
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
        // 完整的请求与响应已由 sendSignedRequest 在失败时打出，这里只补一句语义说明。
        txLog.warn(
          `user_fav_songs_request_failed stage=api_response outerCode=${body.code ?? 'none'} innerCode=${body.req_0?.code ?? 'none'} hasEuin=${Boolean(euin)} reason=unknown attempt=${retryNum + 1} maxAttempts=3`
        )
        throw new Error('获取收藏歌曲失败')
      }

      const data = body.req_0?.data || {}
      const songs = data.songlist || []
      const total = data.dirinfo?.songnum || 0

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
          songCount: data.dirinfo?.songnum,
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
      // ⚠️ 收藏歌单**必须**传 euin：传明文 musicid 或省略都会 code 80050（2026-09-11 实测）。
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
        // 完整的请求与响应已由 sendSignedRequest 在失败时打出，这里只补一句语义说明。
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
          songCount: p.songnum || 0,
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
            // 与 addSongToPlaylist 同源 bug：旧逻辑 getMusicInfo 无 media_mid 返回 null 后走失败的 searchSong。
            // 改为直接取数字 songId（track_info.id），不依赖 file.media_mid。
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
      errorLog.error(`ACCOUNT playlist_remove_failed platform=tx stage=api_request reason=unknown listId=${listId}`)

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
      errorLog.error(`ACCOUNT playlist_delete_failed platform=tx stage=api_request reason=unknown dirid=${dirid}`)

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

  /**
   * 仅取 QQ 歌曲的数字 songId（用于加/删歌单，不需要 file.media_mid）。
   * 复用 musicInfo.js 那个已验证可用的公开详情接口（comm ct:19/cv:1859/uin:0，无需签名），
   * 只抽 track_info.id，不依赖 file.media_mid —— 部分歌曲 track_info 存在但 media_mid 为空，
   * 旧逻辑 getMusicInfo 会因此返回 null 并走失败的 searchSong 兜底，导致误报“没有有效的歌曲可以添加/删除”。
   */
  /**
   * 按歌名+歌手搜索 QQ 曲库，返回歌名精确匹配歌曲的完整信息（含现行 songId/mid）。
   * 用于批量加歌单时 mid 反查失败（无效旧 mid / 下架歌）的兜底。
   * 匹配校验：歌名 normalize 精确相等 + 歌手有交集（本地 singer 为空则跳过歌手校验）。
   */
  async searchSongIdByName(
    name: string,
    singer: string
  ): Promise<TxSearchFixInfo | null> {
    try {
      const keyword = singer ? `${name} ${singer}` : name
      const result = await musicSearch.search(keyword, 1, 5)
      // normalize：去空白+小写+剥掉括号注释（本地歌名常带中文翻译/版本注释，如
      // 「世界ノ全部ガ敵ダトシテモ (就算全世界与我为敌)」，不剥会与曲库「世界ノ全部ガ敵ダトシテモ」匹配失败）。
      // 两边对称剥除；歌名剥完为空则放弃匹配该名（交由歌手兜底判断会误配，直接不命中）。
      const normalize = (s: string) =>
        String(s).replace(/\s+/g, '').toLowerCase().replace(/[（(][^（）()]*[）)]/g, '')
      const targetName = normalize(name)
      const localSinger = normalize(singer)
      const hit = (result?.list ?? []).find((item: any) => {
        if (!item.songId || !targetName) return false
        const resultName = normalize(item.name)
        if (!resultName || resultName !== targetName) return false
        // 歌手交集：搜索结果的任一歌手名出现在本地歌手串中（本地 singer 为空则跳过）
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
      console.log(`[TX_BATCH_ADD] 搜索兜底无精确匹配 | keyword=${keyword} candidates=${JSON.stringify(candidates)}`)
      return null
    } catch (err: any) {
      console.log(`[TX_BATCH_ADD] 搜索兜底异常 | name=${name} err=${err?.message}`)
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
          `[TX_BATCH_ADD] getSongIdByMid 接口异常 | mid=${songmid} | code=${body?.code} reqCode=${body?.req?.code}`
        )
        return null
      }
      const trackInfo = body.req?.data?.track_info
      if (!trackInfo) {
        console.log(`[TX_BATCH_ADD] getSongIdByMid 无 track_info | mid=${songmid}`)
        return null
      }
      const songId = trackInfo.id
      if (!songId || songId === 0) {
        // 前 3 个失败样本 dump 完整 track_info，用于定性 id=0 的真因（限流降级 vs 无版权/下架 vs mid 无效）
        if (dumpDetail) {
          console.log(
            `[TX_BATCH_ADD] id=0 详情快照 | mid=${songmid} | trackInfo=${JSON.stringify(trackInfo)}`
          )
        }
        console.log(`[TX_BATCH_ADD] getSongIdByMid songId 无效 | mid=${songmid} | songId=${songId}`)
        return null
      }
      return songId
    } catch (error: any) {
      console.log(`[TX_BATCH_ADD] getSongIdByMid 异常 | mid=${songmid} | ${error.message}`)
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

  /**
   * 收藏 / 取消收藏专辑（QQ 音乐）。
   *
   * 对应 music.musicasset.AlbumFavWrite 的 FavAlbum / CancelFavAlbum，
   * 与 API/QQMusicApi-new 的 album.fav_album / del_fav_album 同构。
   *
   * ⚠️ v_albumId 必须是**数字专辑 ID**，不是 albumMid ——
   * 本 SDK 里各处流转的 albumId 字段实际存的是 mid，调用前必须先取到数字 ID，
   * 否则服务端会静默拒绝（与收藏歌单 v_playlistId 同为数字 id）。
   *
   * @param albumId 数字专辑 ID
   * @param isFav true=收藏, false=取消收藏
   */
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

      // 登录态失效：1000 / 1001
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
      // 与 addSongToPlaylist 同理：成功但无确认视为静默拒绝
      if (failedIds.length) {
        throw new Error('收藏专辑失败：服务器未确认写入')
      }

      return { success: true, message: isFav ? '收藏成功' : '取消收藏成功' }
    } catch (error: any) {
      txLog.error(
        `album_fav_failed stage=api_request reason=unknown albumId=${numericId} isFav=${isFav} attempt=${retryNum + 1} maxAttempts=3`
      )
      errorLog.error(`ACCOUNT album_fav_failed platform=tx stage=api_request reason=unknown albumId=${numericId}`)

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.favAlbum(albumId, isFav, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * 获取用户收藏的专辑（QQ 音乐）。
   *
   * 对应 music.musicasset.AlbumFavRead / CgiGetAlbumFavInfo，
   * 与 API/QQMusicApi-new 的 user.get_fav_album 同构。
   *
   * ⚠️ 和收藏歌单（getFavPlaylists）一样**必须传 euin**：
   * 传明文 musicid 或省略都会报错（euink 打码值本身可用，见文件顶部 euin 实测注释）。
   *
   * @param page 页码，从 1 开始
   * @param num 每页数量
   */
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
        // 完整的请求与响应已由 sendSignedRequest 在失败时打出，这里只补一句语义说明。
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
          // pubtime 是秒级时间戳；没有时退回 time_public（形如 2023-01-01）
          publishTime: item.pubtime
            ? new Date(Number(item.pubtime) * 1000).toISOString().slice(0, 10)
            : item.time_public || '',
          size: item.songnum ?? 0,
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

  /**
   * 收藏 / 取消收藏歌单（QQ 音乐）。
   *
   * 对应 music.musicasset.PlaylistFavWrite 的 FavPlaylist / CancelFavPlaylist，
   * 与 API/QQMusicApi-new 的 user.fav_songlist / unfav_songlist 同构。
   *
   * ⚠️ 两个易错点（与 favAlbum 同源）：
   * 1. `v_playlistId` 要的是歌单的 **tid / disstid（数字）**，**不是**自建歌单的 dirid
   *    —— 收藏列表里别人的歌单没有 dirid，用 dirid 会打到错误的写接口上。
   * 2. param 必须带 `uin`，且值是 **euin（加密 uin，打码值可用）**，
   *    传明文 musicid 或省略都会失败（见文件顶部 euin 实测注释）。
   *
   * 成功判定与 favAlbum 一致：外层 code / 内层 code / data.result 都要看，
   * 另外 v_failedPlaylistId 非空视为静默失败。
   *
   * @param playlistId 歌单 tid（数字）
   * @param isFav true=收藏, false=取消收藏
   */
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
      errorLog.error(`ACCOUNT playlist_fav_failed platform=tx stage=api_request reason=unknown playlistId=${numericId}`)

      if (retryNum < maxRetries) {
        await new Promise((resolve) => setTimeout(resolve, retryDelay))
        return this.favPlaylist(playlistId, isFav, retryNum + 1)
      }
      throw error
    }
  },

  /**
   * 获取全部收藏专辑（自动翻页，与 wy 的 getAllSubAlbumList 对齐）。
   * 带页数上限兜底，避免异常数据导致死循环。
   */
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
