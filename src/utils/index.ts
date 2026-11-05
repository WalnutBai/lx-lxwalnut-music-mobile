import { dateFormat } from './common'
import he from 'he'

export { tranditionalize as langS2T } from '@/utils/simplify-chinese-main'

export * from './common'

// https://stackoverflow.com/a/53387532
export function compareVer(currentVer: string, targetVer: string): -1 | 0 | 1 {
  // treat non-numerical characters as lower version
  // replacing them with a negative number based on charcode of each character
  const fix = (s: string) => `.${s.toLowerCase().charCodeAt(0) - 2147483647}.`

  const currentVerArr: Array<string | number> = ('' + currentVer)
    .replace(/[^0-9.]/g, fix)
    .split('.')
  const targetVerArr: Array<string | number> = ('' + targetVer).replace(/[^0-9.]/g, fix).split('.')
  let c = Math.max(currentVerArr.length, targetVerArr.length)
  for (let i = 0; i < c; i++) {
    // convert to integer the most efficient way
    currentVerArr[i] = ~~currentVerArr[i]
    targetVerArr[i] = ~~targetVerArr[i]
    if (currentVerArr[i] > targetVerArr[i]) return 1
    else if (currentVerArr[i] < targetVerArr[i]) return -1
  }
  return 0
}

export const toNewMusicInfo = (oldMusicInfo: any): LX.Music.MusicInfo | null => {
  if (!oldMusicInfo || !oldMusicInfo.songmid || !oldMusicInfo.source) {
    return null
  }

  const sourceMeta = oldMusicInfo.meta || {}
  const meta: Record<string, any> = {
    songId: oldMusicInfo.songmid,
    albumName: oldMusicInfo.albumName || sourceMeta.albumName || '',
    picUrl: oldMusicInfo.img || sourceMeta.picUrl || '',
  }
  const newInfo = {
    id:
      typeof oldMusicInfo.songmid === 'string' &&
      oldMusicInfo.songmid.startsWith(`${oldMusicInfo.source}_`)
        ? oldMusicInfo.songmid
        : `${oldMusicInfo.source}_${oldMusicInfo.songmid}`,
    name: oldMusicInfo.name || '',
    alias: oldMusicInfo.alias || '',
    singer: oldMusicInfo.singer || '',
    artists: oldMusicInfo.artists || [],
    source: oldMusicInfo.source,
    interval: oldMusicInfo.interval || '',
    meta: meta as LX.Music.MusicInfoOnline['meta'],
  }

  if (oldMusicInfo.source == 'local') {
    meta.filePath = oldMusicInfo.filePath ?? oldMusicInfo.songmid ?? ''
    meta.ext = oldMusicInfo.ext ?? /\.(\w+)$/.exec(meta.filePath as string)?.[1] ?? ''
    meta.quality = oldMusicInfo.quality ?? oldMusicInfo.meta?.quality
  } else {
    meta.fee = oldMusicInfo.meta?.fee
    meta.mv = oldMusicInfo.meta?.mv
    meta.noCopyrightRcmd = oldMusicInfo.noCopyrightRcmd || oldMusicInfo.meta?.noCopyrightRcmd
    if (oldMusicInfo.originCoverType || oldMusicInfo.meta?.originCoverType) {
      meta.originCoverType = oldMusicInfo.originCoverType || oldMusicInfo.meta.originCoverType
    }
    meta.qualitys = oldMusicInfo.types || sourceMeta.qualitys || []
    meta._qualitys = oldMusicInfo._types || sourceMeta._qualitys || {}
    meta.albumId = oldMusicInfo.albumId || ''
    if ((oldMusicInfo as any).mixSongId) meta.mixSongId = (oldMusicInfo as any).mixSongId

    if (meta._qualitys && typeof meta._qualitys === 'object' && Array.isArray(meta.qualitys)) {
      if (meta._qualitys.flac32bit && !meta._qualitys.hires) {
        meta._qualitys.hires = meta._qualitys.flac32bit
        delete meta._qualitys.flac32bit

        meta.qualitys = meta.qualitys.map((quality) => {
          if (quality.type == 'flac32bit') quality.type = 'hires'
          return quality
        })
      }

      if (meta._qualitys.flac24bit && !meta._qualitys.hires) {
        meta._qualitys.hires = meta._qualitys.flac24bit
        delete meta._qualitys.flac24bit

        meta.qualitys = meta.qualitys.map((quality) => {
          if (quality.type == 'flac24bit') quality.type = 'hires'
          return quality
        })
      }

      if (meta._qualitys.effect && !meta._qualitys.atmos) {
        meta._qualitys.atmos = meta._qualitys.effect
        delete meta._qualitys.effect

        meta.qualitys = meta.qualitys.map((quality) => {
          if (quality.type == 'effect') quality.type = 'atmos'
          return quality
        })
      }

      if (meta._qualitys.effect_plus && !meta._qualitys.atmos_plus) {
        meta._qualitys.atmos_plus = meta._qualitys.effect_plus
        delete meta._qualitys.effect_plus

        meta.qualitys = meta.qualitys.map((quality) => {
          if (quality.type == 'effect_plus') quality.type = 'atmos_plus'
          return quality
        })
      }
    }

    switch (oldMusicInfo.source) {
      case 'wy':
        /*
          Cloud identity must survive conversions: without `cloudSongId` the player can
          only ask for the catalog song, which turns a cloud track into online playback
          (or a switch to another platform).
        */
        if (oldMusicInfo.cloudSongId ?? oldMusicInfo.meta?.cloudSongId) {
          meta.cloudSongId = oldMusicInfo.cloudSongId ?? oldMusicInfo.meta?.cloudSongId
        }
        if (oldMusicInfo.isCloudMusic ?? oldMusicInfo.meta?.isCloudMusic) {
          meta.isCloudMusic = true
        }
        break
      case 'kg':
        meta.hash = oldMusicInfo.hash
        newInfo.id = oldMusicInfo.songmid + '_' + oldMusicInfo.hash
        break
      case 'tx':
        meta.strMediaMid = oldMusicInfo.strMediaMid
        meta.songmid = oldMusicInfo.songmid || oldMusicInfo.songId || oldMusicInfo.id
        meta.albumMid = oldMusicInfo.albumMid
        meta.id = oldMusicInfo.songId || oldMusicInfo.id
        meta.vid = oldMusicInfo.vid || oldMusicInfo.meta?.vid || ''
        break
      case 'mg':
        meta.copyrightId = oldMusicInfo.copyrightId
        meta.lrcUrl = oldMusicInfo.lrcUrl
        meta.mrcUrl = oldMusicInfo.mrcUrl
        meta.trcUrl = oldMusicInfo.trcUrl
        break
      case 'bilibili':
        meta._bilibiliData = oldMusicInfo._bilibiliData
        break
    }
  }

  return newInfo
}

export const normalizeOnlineMusicInfo = <T>(list: T[]): T[] =>
  list.map((item) => {
    const music = item as any
    if (music?.meta?.songId) return item
    return ((toNewMusicInfo(music) as T | null) ?? item)
  })

export const toOldMusicInfo = (minfo: LX.Music.MusicInfo): any => {
  const oInfo: Record<string, any> = {
    name: minfo.name,
    singer: minfo.singer,
    source: minfo.source,
    songmid:
      minfo.meta?.songmid || minfo.meta?.songId || minfo.meta?.id || minfo.songmid || minfo.id,
    interval: minfo.interval,
    albumName: minfo.meta?.albumName,
    img: minfo.meta?.picUrl ?? '',
    typeUrl: {},
  }
  if (minfo.source == 'local') {
    oInfo.filePath = minfo.meta?.filePath
    oInfo.ext = minfo.meta?.ext
    oInfo.quality = minfo.meta?.quality
    oInfo.albumId = ''
    oInfo.types = []
    oInfo._types = {}
  } else {
    oInfo.albumId = minfo.meta?.albumId
    oInfo.types = minfo.meta?.qualitys ?? (minfo as any).types ?? []
    oInfo._types = minfo.meta?._qualitys ?? (minfo as any)._types ?? {}
    oInfo.noCopyrightRcmd = minfo.meta?.noCopyrightRcmd
    if (minfo.source === 'wy' && minfo.meta.cloudSongId) {
      oInfo._cloudSongId = minfo.meta.cloudSongId
    }

    switch (minfo.source) {
      case 'kg':
        oInfo.hash = minfo.meta?.hash
        break
      case 'tx':
        oInfo.strMediaMid = minfo.meta?.strMediaMid || minfo.strMediaMid || ''
        oInfo.songmid =
          minfo.meta?.songmid ||
          minfo.songmid ||
          minfo.meta?.songId ||
          minfo.meta?.id ||
          minfo.id ||
          minfo.meta?.strMediaMid ||
          ''
        oInfo.albumMid = minfo.meta?.albumMid || minfo.albumMid || ''
        oInfo.songId = minfo.meta?.id || minfo.meta?.songId || minfo.songId || minfo.id || ''
        oInfo.vid = minfo.meta?.vid || minfo.vid || ''
        break
      case 'mg':
        oInfo.copyrightId = minfo.meta?.copyrightId
        oInfo.lrcUrl = minfo.meta?.lrcUrl
        oInfo.mrcUrl = minfo.meta?.mrcUrl
        oInfo.trcUrl = minfo.meta?.trcUrl
        break
      case 'bilibili':
        oInfo._bilibiliData = minfo.meta?._bilibiliData
        break
    }
  }

  return oInfo
}

export const fixNewMusicInfoQuality = (musicInfo: LX.Music.MusicInfo) => {
  if (musicInfo.source == 'local') return musicInfo

  // @ts-expect-error
  if (musicInfo.meta?._qualitys?.flac32bit && !musicInfo.meta?._qualitys?.hires) {
    // @ts-expect-error
    musicInfo.meta._qualitys.hires = musicInfo.meta._qualitys.flac32bit
    // @ts-expect-error
    delete musicInfo.meta._qualitys.flac32bit

    musicInfo.meta.qualitys = musicInfo.meta.qualitys.map((quality) => {
      // @ts-expect-error
      if (quality.type == 'flac32bit') quality.type = 'hires'
      return quality
    })
  }

  // @ts-expect-error
  if (musicInfo.meta?._qualitys?.flac24bit && !musicInfo.meta?._qualitys?.hires) {
    // @ts-expect-error
    musicInfo.meta._qualitys.hires = musicInfo.meta._qualitys.flac24bit
    // @ts-expect-error
    delete musicInfo.meta._qualitys.flac24bit

    musicInfo.meta.qualitys = musicInfo.meta.qualitys.map((quality) => {
      // @ts-expect-error
      if (quality.type == 'flac24bit') quality.type = 'hires'
      return quality
    })
  }

  // @ts-expect-error
  if (musicInfo.meta?._qualitys?.effect && !musicInfo.meta?._qualitys?.atmos) {
    // @ts-expect-error
    musicInfo.meta._qualitys.atmos = musicInfo.meta._qualitys.effect
    // @ts-expect-error
    delete musicInfo.meta._qualitys.effect

    musicInfo.meta.qualitys = musicInfo.meta.qualitys.map((quality) => {
      // @ts-expect-error
      if (quality.type == 'effect') quality.type = 'atmos'
      return quality
    })
  }

  // @ts-expect-error
  if (musicInfo.meta?._qualitys?.effect_plus && !musicInfo.meta?._qualitys?.atmos_plus) {
    // @ts-expect-error
    musicInfo.meta._qualitys.atmos_plus = musicInfo.meta._qualitys.effect_plus
    // @ts-expect-error
    delete musicInfo.meta._qualitys.effect_plus

    musicInfo.meta.qualitys = musicInfo.meta.qualitys.map((quality) => {
      // @ts-expect-error
      if (quality.type == 'effect_plus') quality.type = 'atmos_plus'
      return quality
    })
  }

  return musicInfo
}

export const filterMusicList = <T extends LX.Music.MusicInfo>(list: T[]): T[] => {
  const ids = new Set<string>()
  return list.filter((s) => {
    if (!s.id || ids.has(s.id) || !s.name) return false
    if (s.singer == null) s.singer = ''
    ids.add(s.id)
    return true
  })
}

export const deduplicationList = <T extends LX.Music.MusicInfo>(list: T[]): T[] => {
  const ids = new Set<string>()
  return list.filter((s) => {
    if (ids.has(s.id)) return false
    ids.add(s.id)
    return true
  })
}

export const dateFormat2 = (time: number): string => {
  let differ = Math.trunc((Date.now() - time) / 1000)
  if (differ < 60) {
    return global.i18n.t('date_format_second', { num: differ })
  } else if (differ < 3600) {
    return global.i18n.t('date_format_minute', { num: Math.trunc(differ / 60) })
  } else if (differ < 86400) {
    return global.i18n.t('date_format_hour', { num: Math.trunc(differ / 3600) })
  } else {
    return dateFormat(time)
  }
}

export const formatPlayCount = (num: number): string => {
  if (num > 100000000) return `${Math.trunc(num / 10000000) / 10}亿`
  if (num > 10000) return `${Math.trunc(num / 1000) / 10}万`
  return String(num)
}

export const decodeName = (str: string | null = '') => {
  if (!str) return ''
  return he.decode(str)
}
