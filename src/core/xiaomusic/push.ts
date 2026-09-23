import { getMusicUrl } from '@/core/music'
import { QUALITY_RANK } from '@/core/music/utils'
import { validateAudioUrl } from '@/core/music/urlValidator'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import {
  fetchCloudDevices,
  playUrlOnCloud,
  pauseCloud,
  getStatusCloud,
  setVolumeCloud,
  type CloudDevice,
} from '@/core/xiaomusic/xiaomiCloud'
import { rewriteForSpeaker, rewriteForSpeakerAt } from '@/core/xiaomusic/localProxy'
import { recordExternalPlay } from '@/core/init/player/playStats'
import { emitXiaomiSeekTrace } from '@/core/xiaomusic/seekLog'

/** 把音乐时长字段（"02:30" 或 "150" 或 150）解析为秒，无法解析返回 0。 */
function parseInterval(v: unknown): number {
  if (typeof v === 'number' && v > 0) return v
  if (typeof v !== 'string' || !v) return 0
  if (v.includes(':')) {
    const parts = v.split(':').map(Number)
    if (parts.some(isNaN)) return 0
    return parts.reduce((acc, n) => acc * 60 + n, 0)
  }
  const n = Number(v)
  return isNaN(n) ? 0 : n
}
export interface XiaomiPlaybackProgress {
  position: number
  duration: number
  isPlaying: boolean
  canSeek: boolean
}

interface XiaomiPlaybackSession extends XiaomiPlaybackProgress {
  musicInfo: LX.Music.MusicInfo | LX.Music.MusicInfoOnline
  sourceUrl: string
  streamOffset: number
  devicePosition: number
  startedAt: number
  quality: LX.Quality
  ignoreStatusUntil: number
  pausedByUser: boolean
  interruptedByExternal: boolean
}

let playbackSession: XiaomiPlaybackSession | null = null
type ProgressListener = (progress: XiaomiPlaybackProgress) => void
const progressListeners = new Set<ProgressListener>()

const currentSessionPosition = (): number => {
  if (!playbackSession) return 0
  const elapsed =
    playbackSession.isPlaying && playbackSession.startedAt
      ? (Date.now() - playbackSession.startedAt) / 1000
      : 0
  return Math.min(
    playbackSession.duration || Number.MAX_SAFE_INTEGER,
    playbackSession.position + elapsed
  )
}

const notifyProgress = () => {
  const progress = getXiaomiPlaybackProgress()
  for (const listener of progressListeners) listener(progress)
}

const setSessionPosition = (position: number, isPlaying: boolean) => {
  if (!playbackSession) return
  playbackSession.position = Math.max(
    0,
    Math.min(playbackSession.duration || Number.MAX_SAFE_INTEGER, position)
  )
  playbackSession.isPlaying = isPlaying
  playbackSession.startedAt = isPlaying ? Date.now() : 0
  notifyProgress()
}

export const getXiaomiPlaybackProgress = (): XiaomiPlaybackProgress => ({
  position: currentSessionPosition(),
  duration: playbackSession?.duration ?? 0,
  isPlaying: playbackSession?.isPlaying ?? false,
  canSeek: playbackSession?.canSeek ?? false,
})

export const addXiaomiProgressListener = (listener: ProgressListener): (() => void) => {
  progressListeners.add(listener)
  return () => progressListeners.delete(listener)
}

function getDid(): string {
  return (settingState.setting['common.xiaomusic_did'] || '').trim()
}

function ensureConfig(): { did: string } | null {
  const did = getDid()
  if (!did) {
    // 未配置设备 ID：静默处理，不弹「未配置小爱协同设备 ID…」提醒。
    // 该函数会被进入界面时的自动查询（fetchXiaomiPlayerStatus 等）多次调用，
    // 未配置状态下弹 toast 会连续骚扰不想用此功能的用户。
    return null
  }
  return { did }
}

export interface XiaomiDevice {
  did: string
  name: string
}

export const fetchXiaomiDevices = async (): Promise<XiaomiDevice[]> => {
  const devices: CloudDevice[] = await fetchCloudDevices()
  return devices.map((d) => ({ did: d.did, name: d.name }))
}

export const pushMusicToXiaomiSpeaker = async (
  musicInfo: LX.Music.MusicInfo | LX.Music.MusicInfoOnline
): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const source = musicInfo.source || '?'
  const rawQualitySizes = musicInfo.meta._qualitys
  const qualitySizes = (rawQualitySizes ?? {}) as Record<string, { size: string | null }>
  const availableQualities = Object.keys(qualitySizes) as LX.Quality[]
  const mp3Qualities: LX.Quality[] = ['320k', '128k']
  const qualitiesToTry =
    availableQualities.length === 0
      ? mp3Qualities
      : [
          ...mp3Qualities.filter((quality) => availableQualities.includes(quality)),
          ...availableQualities
            .filter((quality) => QUALITY_RANK.includes(quality) && !mp3Qualities.includes(quality))
            .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b)),
        ]
  const originalCacheValidation = settingState.setting['player.enableCacheValidation']
  settingState.setting['player.enableCacheValidation'] = false
  try {
    let audioUrl = ''
    let usedQuality: LX.Quality | null = null
    for (const quality of qualitiesToTry) {
      try {
        const url = await getMusicUrl({
          musicInfo,
          quality,
          isRefresh: true,
          allowToggleSource: false,
        })
        if (!url) continue
        const validation = await validateAudioUrl(
          url,
          quality,
          qualitySizes,
          () => {},
          { source }
        )
        if (!validation.valid) continue
        audioUrl = url
        usedQuality = (
          validation.actualQuality && validation.actualQuality !== quality
            ? validation.actualQuality
            : quality
        ) as LX.Quality
        break
      } catch (error: unknown) {
        log.warn(
          `XIAOAI load_url_retry quality=${quality} reason=${error instanceof Error ? error.message : String(error)} action=try_next_quality`
        )
      }
    }
    if (!audioUrl || !usedQuality) throw new Error(global.i18n.t('xiaomusic_no_quality'))
    const finalUrl = await rewriteForSpeaker(audioUrl)
    await playUrlOnCloud(cfg.did, finalUrl, { skipRewrite: true })
    updateSetting({ 'common.xiaomusic_last_url': finalUrl })
    const duration = parseInterval(musicInfo.interval)
    playbackSession = {
      musicInfo,
      sourceUrl: audioUrl,
      quality: usedQuality,
      streamOffset: 0,
      devicePosition: 0,
      position: 0,
      duration,
      isPlaying: true,
      canSeek: duration > 0 && mp3Qualities.includes(usedQuality),
      startedAt: Date.now(),
      ignoreStatusUntil: Date.now() + 5000,
      pausedByUser: false,
      interruptedByExternal: false,
    }
    notifyProgress()
    await recordExternalPlay(musicInfo as LX.Music.MusicInfo, 'xiaoai', duration)
  } finally {
    settingState.setting['player.enableCacheValidation'] = originalCacheValidation
  }
}

/** 暂停当前小爱播放，并保存当前播放位置。 */
export const stopXiaomiSpeaker = async (): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  try {
    const position = currentSessionPosition()
    await pauseCloud(cfg.did)
    if (playbackSession) {
      playbackSession.pausedByUser = true
      playbackSession.interruptedByExternal = false
    }
    setSessionPosition(position, false)
    toast(global.i18n.t('xiaomusic_paused'))
  } catch (error: unknown) {
    log.error(
      `XIAOAI pause_failed device=${cfg.did} stage=cloud_command reason=${error instanceof Error ? error.message : String(error)}`
    )
    toast(
      global.i18n.t('xiaomusic_op_fail') + (error instanceof Error ? error.message : String(error))
    )
  }
}

/** 从暂停或外部打断位置恢复；没有播放会话时重推上一次 URL。 */
export const resumeXiaomiSpeaker = async (): Promise<void> => {
  if (playbackSession) {
    const position = currentSessionPosition()
    playbackSession.pausedByUser = false
    if (playbackSession.canSeek) {
      await seekXiaomiSpeaker(position, true)
    } else {
      const cfg = ensureConfig()
      if (!cfg) return
      const finalUrl = await rewriteForSpeaker(playbackSession.sourceUrl)
      await playUrlOnCloud(cfg.did, finalUrl, { skipRewrite: true })
      playbackSession.streamOffset = 0
      playbackSession.devicePosition = 0
      playbackSession.ignoreStatusUntil = Date.now() + 5000
      setSessionPosition(0, true)
    }
    playbackSession.interruptedByExternal = false
    toast(global.i18n.t('xiaomusic_resumed'))
    return
  }

  const cfg = ensureConfig()
  if (!cfg) return
  const lastUrl = (settingState.setting['common.xiaomusic_last_url'] || '').trim()
  if (!lastUrl) {
    toast(global.i18n.t('xiaomusic_no_resume'))
    return
  }
  await playUrlOnCloud(cfg.did, lastUrl, { skipRewrite: true })
  toast(global.i18n.t('xiaomusic_resumed'))
}

export const seekXiaomiSpeaker = async (
  position: number,
  forcePlaying?: boolean
): Promise<void> => {
  const traceId = `seek-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
  let stage = 'validate-session'
  try {
    const cfg = ensureConfig()
    if (!cfg || !playbackSession) throw new Error('当前没有可定位的小爱播放会话')
    const duration = playbackSession.duration
    if (!(duration > 0)) throw new Error('当前歌曲缺少时长，无法拖动播放')
    if (!playbackSession.canSeek)
      throw new Error('当前音频格式暂不支持拖动，请使用 320k 或 128k 音质')
    const target = Math.max(0, Math.min(duration, position))
    const shouldPlay = forcePlaying ?? !playbackSession.pausedByUser
    emitXiaomiSeekTrace(
      traceId,
      'start',
      `target=${target.toFixed(2)}s duration=${duration.toFixed(2)}s shouldPlay=${shouldPlay} pausedByUser=${playbackSession.pausedByUser} interruptedByExternal=${playbackSession.interruptedByExternal}`
    )
    stage = 'refresh-source-url'
    const freshUrl = await getMusicUrl({
      musicInfo: playbackSession.musicInfo,
      quality: playbackSession.quality,
      isRefresh: true,
      allowToggleSource: false,
    })
    if (!freshUrl) throw new Error('刷新在线音频地址失败')
    playbackSession.sourceUrl = freshUrl
    stage = 'prepare-relay'
    const relayUrl = await rewriteForSpeakerAt(freshUrl, target, duration, traceId)
    stage = 'replace-device-session'
    await playUrlOnCloud(cfg.did, relayUrl, { skipRewrite: true, forceNewSession: true, traceId })
    playbackSession.streamOffset = target
    playbackSession.devicePosition = 0
    playbackSession.ignoreStatusUntil = Date.now() + 5000
    playbackSession.pausedByUser = !shouldPlay
    updateSetting({ 'common.xiaomusic_last_url': relayUrl })
    setSessionPosition(target, true)
    if (!shouldPlay) {
      stage = 'restore-paused-state'
      await pauseCloud(cfg.did)
      setSessionPosition(target, false)
    }
    playbackSession.interruptedByExternal = false
    emitXiaomiSeekTrace(traceId, 'complete', `target=${target.toFixed(2)}s`)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error)
    emitXiaomiSeekTrace(traceId, stage, message, 'error')
    throw new Error(`拖动失败（${stage}）：${message}`)
  }
}

export interface XiaomiPlayerStatus {
  status: number
  volume: number
  position?: number
  duration?: number
}

/** 获取播放状态并纠偏本地进度时钟。 */
/** 获取设备位置用于校准；播放/暂停状态只由本地用户操作或外部打断决定。 */
export const fetchXiaomiPlayerStatus = async (): Promise<XiaomiPlayerStatus | null> => {
  const cfg = ensureConfig()
  if (!cfg) return null
  const status = await getStatusCloud(cfg.did)
  if (status && playbackSession) {
    const remotePosition = Number(status.position)
    const remoteDuration = Number(status.duration)
    if (Number.isFinite(remoteDuration) && remoteDuration > 0) {
      playbackSession.duration = remoteDuration
    }
    if (Number.isFinite(remotePosition) && Date.now() >= playbackSession.ignoreStatusUntil) {
      if (remotePosition > playbackSession.devicePosition + 1) {
        playbackSession.devicePosition = remotePosition
        setSessionPosition(
          playbackSession.streamOffset + remotePosition,
          playbackSession.pausedByUser ? false : playbackSession.isPlaying
        )
      }
    }
  }
  return status
}
/** 记录非本应用控制命令造成的外部打断，并冻结当前播放断点。 */
export const markXiaomiExternalInterruption = (): XiaomiPlaybackProgress | null => {
  if (!playbackSession || playbackSession.pausedByUser || !playbackSession.isPlaying) return null
  const progress = getXiaomiPlaybackProgress()
  playbackSession.interruptedByExternal = true
  playbackSession.pausedByUser = false
  setSessionPosition(progress.position, false)
  log.info(
    `XIAOAI playback_interrupted position=${progress.position.toFixed(2)}s duration=${progress.duration.toFixed(2)}s name="${playbackSession.musicInfo.name}" source=${playbackSession.musicInfo.source} action=freeze`
  )
  return progress
}

/** 设置小爱音箱音量（0-100）。 */
export const setXiaomiVolume = async (volume: number): Promise<void> => {
  const cfg = ensureConfig()
  if (!cfg) return
  const v = Math.max(0, Math.min(100, Math.round(volume)))
  try {
    await setVolumeCloud(cfg.did, v)
  } catch (err: any) {
    log.error(`XIAOAI volume_set_failed device=${cfg.did} stage=cloud_command reason=${err?.message}`)
    toast(global.i18n.t('xiaomusic_volume_fail') + (err?.message || String(err)))
  }
}
