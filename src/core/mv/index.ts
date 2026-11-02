import { getMvUrl as getWyMvUrl } from '@/utils/musicSdk/wy/mv.js'
import { getMvUrl as getTxMvUrl } from '@/utils/musicSdk/tx/mv.js'
import { getMvUrl as getKgMvUrl } from '@/utils/musicSdk/kg/mv.js'
import { getData, saveData } from '@/plugins/storage'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'


export type MvPlatform = 'wy' | 'tx' | 'kg'

export interface MvQuality {
  resolution: number
  label: string
}

export interface MvTarget {
  platform: MvPlatform
  id: string
  songName?: string
  singerName?: string
}

export interface MvPlaybackRequest {
  url: string
  title?: string
  artist?: string
  resolution?: number
  target?: MvTarget
}

export const MV_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 3.5, 4, 5]

export const MV_HOLD_SPEEDS = [1.5, 2, 2.5, 3]

export const isKgMvHash = (id: string): boolean => /^[0-9a-fA-F]{32}$/.test(String(id))

export const getMvQualityLabel = (platform: MvPlatform, resolution: number): string =>
  platform === 'tx'
    ? resolution >= 1080
      ? '超清'
      : resolution >= 720
        ? '高清'
        : '标清'
    : `${resolution}P`

export const getMvQualities = (platform: MvPlatform, id: string): MvQuality[] => {
  const list =
    platform === 'tx'
      ? [1080, 720, 480]
      : platform === 'kg' && isKgMvHash(id)
        ? [1080]
        : [1080, 720, 480, 240]
  return list.map((resolution) => ({ resolution, label: getMvQualityLabel(platform, resolution) }))
}

export const pickMvQuality = (qualities: MvQuality[], preferred: number): number =>
  qualities.find((item) => item.resolution === preferred)?.resolution ??
  qualities.find((item) => item.resolution <= preferred)?.resolution ??
  qualities[0]?.resolution ??
  720

const requireUrl = (url?: string): string => {
  if (!url) throw new Error('获取MV链接失败')
  return url
}

export const resolveMvUrl = async (target: MvTarget, resolution: number): Promise<string> => {
  switch (target.platform) {
    case 'wy': {
      const data = (await getWyMvUrl(target.id, resolution)) as { url?: string }
      return requireUrl(data?.url)
    }
    case 'tx': {
      const data = (await getTxMvUrl(target.id, resolution)) as { url?: string }
      return requireUrl(data?.url)
    }
    case 'kg': {
      const data = (await getKgMvUrl(
        target.id,
        target.songName ?? '',
        target.singerName ?? '',
        resolution
      )) as { url?: string }
      return requireUrl(data?.url)
    }
    default:
      throw new Error('该平台暂不支持 MV 播放')
  }
}

export interface MvPlayerPrefs {
  resolution: number
  holdSpeed: number
}

const MV_PREFS_KEY = '@mv_player_prefs'
const DEFAULT_PREFS: MvPlayerPrefs = { resolution: 1080, holdSpeed: 2 }

let prefsCache: MvPlayerPrefs | null = null

export const getMvPlayerPrefs = async (): Promise<MvPlayerPrefs> => {
  if (!prefsCache) {
    let saved: Partial<MvPlayerPrefs> | null = null
    try {
      saved = await getData<Partial<MvPlayerPrefs>>(MV_PREFS_KEY)
    } catch {
      saved = null
    }
    const merged = { ...DEFAULT_PREFS, ...(saved ?? {}) }
    if (!MV_SPEEDS.includes(merged.holdSpeed)) merged.holdSpeed = DEFAULT_PREFS.holdSpeed
    if (typeof merged.resolution !== 'number' || merged.resolution <= 0) {
      merged.resolution = DEFAULT_PREFS.resolution
    }
    prefsCache = merged
  }
  return prefsCache
}

export const saveMvPlayerPrefs = (patch: Partial<MvPlayerPrefs>) => {
  prefsCache = { ...(prefsCache ?? DEFAULT_PREFS), ...patch }
  void saveData(MV_PREFS_KEY, prefsCache).catch(() => {})
}

const normalizePlatform = (source: string): MvPlatform | null =>
  source === 'wy' || source === 'tx' || source === 'kg' ? source : null

export const getMvTargetFromMusicInfo = (musicInfo: LX.Music.MusicInfo): MvTarget | null => {
  const platform = normalizePlatform(musicInfo.source)
  if (!platform) return null

  const meta = (musicInfo.meta ?? {}) as Record<string, any>
  const rawId =
    platform === 'wy'
      ? meta.mv
      : platform === 'tx'
        ? meta.vid
        : meta.mixSongId || (musicInfo as any).mixSongId || meta.songId
  const id = rawId == null ? '' : String(rawId)
  if (!id || id === '0') return null

  return {
    platform,
    id,
    songName: musicInfo.name,
    singerName: musicInfo.singer,
  }
}

export interface MvPlayMeta {
  title?: string
  artist?: string
}

export const openMv = async (target: MvTarget, meta: MvPlayMeta = {}): Promise<void> => {
  const qualities = getMvQualities(target.platform, target.id)
  const prefs = await getMvPlayerPrefs()
  const resolution = pickMvQuality(qualities, prefs.resolution)
  try {
    const url = await resolveMvUrl(target, resolution)
    global.app_event.showVideoPlayer({
      url,
      resolution,
      target,
      title: meta.title,
      artist: meta.artist,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log.warn(
      `MV resolve_failed platform=${target.platform} mvId=${target.id} res=${resolution} reason=${message}`
    )
    toast(message || '获取MV失败')
  }
}

export const openMvFromMusicInfo = async (
  musicInfo: LX.Music.MusicInfo,
  meta: MvPlayMeta = {}
): Promise<void> => {
  const target = getMvTargetFromMusicInfo(musicInfo)
  if (!target) {
    if (musicInfo.source !== 'wy' && musicInfo.source !== 'tx' && musicInfo.source !== 'kg') {
      toast('该平台暂不支持 MV 播放')
    } else {
      toast('该歌曲暂无 MV')
    }
    return
  }
  await openMv(target, { title: musicInfo.name, artist: musicInfo.singer, ...meta })
}
