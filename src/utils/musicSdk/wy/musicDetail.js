import { httpFetch } from '../../request'
import settingState from '@/store/setting/state'
import { sanitizeCookieWithLog } from '@/utils/cookie'
import { weapi } from './utils/crypto'
import { dateFormat, formatPlayTime, sizeFormate } from '../../index'
import { getBatchMusicQualityInfo } from './quality_detail'
import { updateListMusics } from '@/core/list'
import playerState from '@/store/player/state'
import { allMusicList } from '@/utils/listManage'

const fetchingDetails = new Set()

const getAlias = (item) => {
  const aliases = Array.isArray(item.alia)
    ? item.alia
    : Array.isArray(item.alias)
      ? item.alias
      : item.alias
        ? [item.alias]
        : []
  return aliases.length ? aliases[0] : ''
}

/**
 * Fetch detailed quality info for a single song on demand and merge it into existing info
 */
export const fetchAndApplyDetailedQuality = async (musicInfo, retryNum = 0, silent = false) => {
  let latestMusicInfo = null
  for (const list of allMusicList.values()) {
    const found = list.find((item) => item.id === musicInfo.id)
    if (found) {
      latestMusicInfo = found
      break
    }
  }
  const currentMusicInfo = latestMusicInfo || musicInfo
  const currentMeta = currentMusicInfo.meta
  if (!currentMeta) return currentMusicInfo
  if (currentMeta._full) return currentMusicInfo

  const songId = currentMeta.songId
  if (!songId) return currentMusicInfo
  if (fetchingDetails.has(songId) && retryNum === 0) return currentMusicInfo
  if (retryNum === 0) fetchingDetails.add(songId)

  try {
    const requestObj = httpFetch(
      `https://music.163.com/api/song/music/detail/get?songId=${songId}`,
      {
        method: 'get',
        timeout: 15000,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
          origin: 'https://music.163.com',
        },
      }
    )
    const { body, statusCode } = await requestObj.promise

    if (statusCode !== 200 || !body || body.code !== 200) {
      throw new Error('Failed to get song quality information from API')
    }

    const data = body.data
    if (!data) throw new Error('音质详情缺少 data 字段')

    // 必须基于 currentMusicInfo 合并：列表里的条目可能已经被搜索补全/其它流程更新过，
    // 用入参 musicInfo 的 meta 会把更新后的档位（甚至 master）覆盖回旧值。
    const newTypes = [...(currentMeta.qualitys ?? [])]
    const new_Types = { ...(currentMeta._qualitys ?? {}) }

    if (data.jm && data.jm.size && !new_Types.master) {
      const size = sizeFormate(data.jm.size)
      newTypes.push({ type: 'master', size })
      new_Types.master = { size }
    }

    if (data.je && data.je.size && !new_Types.atmos) {
      const size = sizeFormate(data.je.size)
      newTypes.push({ type: 'atmos', size })
      new_Types.atmos = { size }
    }

    const updatedMusicInfo = {
      ...currentMusicInfo,
      meta: {
        ...currentMeta,
        qualitys: newTypes,
        _qualitys: new_Types,
        _full: true,
      },
    }

    const listIdsToUpdate = []
    for (const [listId, list] of allMusicList.entries()) {
      if (list.some((item) => item.id === currentMusicInfo.id)) {
        listIdsToUpdate.push(listId)
      }
    }

    if (listIdsToUpdate.length) {
      void updateListMusics(listIdsToUpdate.map((id) => ({ id, musicInfo: updatedMusicInfo })))
    } else {
      global.app_event.musicInfoUpdate(updatedMusicInfo)
    }

    if (playerState.playMusicInfo.musicInfo?.id === currentMusicInfo.id) {
      playerState.playMusicInfo.musicInfo.meta = updatedMusicInfo.meta
    }

    fetchingDetails.delete(songId)
    return updatedMusicInfo
  } catch (error) {
    if (++retryNum > 2) {
      console.error(
        `Failed to fetch details for ${musicInfo.name} after max retries:`,
        error instanceof Error ? error.message : error
      )
      fetchingDetails.delete(songId)
      return { ...currentMusicInfo, meta: { ...currentMeta, _full: false } }
    }

    const delay = 200
    await new Promise((resolve) => setTimeout(resolve, delay))

    return fetchAndApplyDetailedQuality(currentMusicInfo, retryNum, silent)
  }
}

export default {
  getSinger(singers) {
    let arr = []
    singers?.forEach((singer) => {
      arr.push(singer.name)
    })
    return arr.join('、')
  },
  async filterList({ songs, privileges, forceQualityDetail = false }) {
    if (songs.length && songs[0].album && songs[0].duration != null) {
      songs = songs.map((item) => ({
        id: item.id,
        name: item.name,
        alia: Array.isArray(item.alia)
          ? item.alia
          : Array.isArray(item.alias)
            ? item.alias
            : item.alias
              ? [item.alias]
              : [],
        ar: item.artists,
        al: item.album,
        dt: item.duration,
        publishTime: item.album?.publishTime,
        pc: item.pc,
        fee: item.fee,
        originCoverType: item.originCoverType,
        noCopyrightRcmd: item.noCopyrightRcmd,
        mv: item.mv,
        l: item.lMusic,
        m: item.mMusic,
        h: item.hMusic,
        sq: item.sqMusic,
        hr: item.hrMusic,
      }))
    }

    const list = []
    let qualityInfoMap = {}

    if (
      !forceQualityDetail &&
      songs.length &&
      (songs[0].h || songs[0].m || songs[0].l || songs[0].sq)
    ) {
      songs.forEach((item) => {
        const types = []
        const _types = {}
        let size

        if (item.hr) {
          size = sizeFormate(item.hr.size)
          types.push({ type: 'hires', size })
          _types.hires = { size }
        }
        if (item.sq) {
          size = sizeFormate(item.sq.size)
          types.push({ type: 'flac', size })
          _types.flac = { size }
        }
        if (item.h) {
          size = sizeFormate(item.h.size)
          types.push({ type: '320k', size })
          _types['320k'] = { size }
        }
        if (item.m) {
          size = sizeFormate(item.m.size)
          types.push({ type: '128k', size })
          _types['128k'] = { size }
        }
        if (item.l) {
          size = sizeFormate(item.l.size)
          if (!_types['128k']) {
            types.push({ type: '128k', size })
            _types['128k'] = { size }
          }
        }
        types.reverse()
        qualityInfoMap[item.id] = { types, _types }
      })
    } else {
      const idList = songs.map((item) => item.id)
      qualityInfoMap = await getBatchMusicQualityInfo(idList)
    }

    songs.forEach((item, index) => {
      const { types = [], _types = {} } = qualityInfoMap[item.id] || { types: [], _types: {} }

      if (item.pc) {
        list.push({
          id: 'wy_' + item.id,
          name: item.pc.sn ?? '',
          alias: getAlias(item),
          singer: item.pc.ar ?? '',
          source: 'wy',
          interval: formatPlayTime(item.dt / 1000),
          meta: {
            songId: item.id,
            fee: item.fee,
            albumName: item.pc.alb ?? '',
            albumId: item.al?.id,
            picUrl: item.al?.picUrl,
            qualitys: types,
            _qualitys: _types,
            noCopyrightRcmd: item.noCopyrightRcmd,
          },
          releaseDate: item.publishTime ? dateFormat(item.publishTime, 'Y-M-D') : null,
          songmid: item.id,
          img: item.al?.picUrl ?? '',
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
        })
      } else {
        list.push({
          id: 'wy_' + item.id,
          name: item.name ?? '',
          alias: getAlias(item),
          singer: this.getSinger(item.ar),
          artists: item.ar,
          albumName: item.al?.name,
          albumId: item.al?.id,
          source: 'wy',
          interval: formatPlayTime(item.dt / 1000),
          meta: {
            songId: item.id,
            fee: item.fee,
            albumName: item.al?.name,
            albumId: item.al?.id,
            picUrl: item.al?.picUrl,
            qualitys: types,
            _qualitys: _types,
            originCoverType: item.originCoverType,
            noCopyrightRcmd: item.noCopyrightRcmd,
            mv: item.mv,
          },
          releaseDate: item.publishTime ? dateFormat(item.publishTime, 'Y-M-D') : null,
          songmid: item.id,
          img: item.al?.picUrl,
          lrc: null,
          otherSource: null,
          types,
          _types,
          typeUrl: {},
        })
      }
    })
    return list
  },
  async getList(ids = [], retryNum = 0, forceQualityDetail = false) {
    if (retryNum > 2) return Promise.reject(new Error('try max num'))
    if (!ids.length) return { source: 'wy', list: [] }

    const BATCH_SIZE = 500
    if (ids.length > BATCH_SIZE) {
      const batches = []
      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        batches.push(ids.slice(i, i + BATCH_SIZE))
      }
      const results = await Promise.all(
        batches.map((batch) => this.getList(batch, retryNum, forceQualityDetail))
      )
      return { source: 'wy', list: results.flatMap((r) => r.list) }
    }

    try {
      /*
        2026-11-05 fix for "logged in, yet a NetEase playlist returns no songs":
        this `song/detail` request was ALWAYS anonymous (no cookie in the headers), while the
        preceding `playlist/detail` call did send one. That mismatch meant a logged-in user was
        throttled as anonymous (-462 / 460) and paid tracks came back with incomplete `privileges`.
        The login cookie is now sent on both steps.
      */
      const cookie = sanitizeCookieWithLog(settingState.setting['common.wy_cookie'], 'wy/detail')
      // Diagnostic: did the song-detail request carry a cookie? (Logcat filter `[WY][detail]`)
      console.log(
        `[WY][detail] song_detail_start ids=${ids.length} cookie=${cookie ? `yes(len=${cookie.length})` : 'none'} retry=${retryNum}`
      )
      const requestObj = httpFetch('https://music.163.com/weapi/v3/song/detail', {
        method: 'post',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
          origin: 'https://music.163.com',
          ...(cookie ? { cookie } : {}),
        },
        form: weapi({
          c: '[' + ids.map((id) => '{"id":' + id + '}').join(',') + ']',
          ids: '[' + ids.join(',') + ']',
        }),
      })
      const { body, statusCode } = await requestObj.promise
      if (statusCode != 200 || body.code !== 200) throw new Error('获取歌曲详情失败')
      return {
        source: 'wy',
        list: await this.filterList({ ...body, forceQualityDetail }),
      }
    } catch (error) {
      console.log(
        `[WY][detail] get_song_detail_failed, retry_attempt=${retryNum + 1}...`,
        error.message
      )
      /*
        2026-11-05: retries used to fire IMMEDIATELY after a failure, but NetEase is usually rate
        limiting or risk-controlling at that point, so an immediate retry just fails again and the
        three attempts end as `try max num`. Back off a little instead.
      */
      await new Promise((resolve) => setTimeout(resolve, 300 * (retryNum + 1)))
      return this.getList(ids, retryNum + 1, forceQualityDetail)
    }
  },
}
