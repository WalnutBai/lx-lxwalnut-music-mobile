import { setVolumeRaw } from '@/plugins/player'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { getListMusicSync } from '@/utils/listManage'
import { setTempList } from '@/core/list'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { LIST_IDS } from '@/config/constant'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import {
  fetchXiaomiPlayerStatus,
  isXiaomiSpeakerPaused,
  pushMusicToXiaomiSpeaker,
  resumeXiaomiSpeaker,
  seekXiaomiSpeaker,
  setXiaomiVolume,
  stopXiaomiSpeaker,
} from './push'
import { updateSetting } from '@/core/common'
import * as playlistService from './xiaomiPlaylistService'

const SAME_SONG_PUSH_GAP = 5000
const CAST_TEMP_LIST_ID = 'xiaoai_cast'

let active = false
let bound = false
let mutedVolume: number | null = null
let lastPushedId = ''
let lastPushedAt = 0
let pushing = false
let pendingPush = false
let lastFailureToastAt = 0
let lastSeekErrorId = ''

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error))

const unwrapCurrentMusic = (): LX.Music.MusicInfo | null => {
  const raw = playerState.playMusicInfo.musicInfo
  if (!raw) return null
  return ('progress' in raw ? raw.metadata.musicInfo : raw) as LX.Music.MusicInfo
}

const appPlayer = () => require('@/core/player/player') as typeof import('@/core/player/player')

export const isCastActive = () => active

const applyMute = async (mute: boolean) => {
  try {
    if (mute) {
      if (mutedVolume == null) mutedVolume = settingState.setting['player.volume'] ?? 1
      await setVolumeRaw(0)
    } else {
      const volume = mutedVolume ?? settingState.setting['player.volume'] ?? 1
      mutedVolume = null
      await setVolumeRaw(volume)
    }
  } catch (error: unknown) {
    log.warn(`XIAOAI cast_volume_failed mute=${mute} reason=${errorMessage(error)}`)
  }
}

const pushCurrent = async (): Promise<void> => {
  const musicInfo = unwrapCurrentMusic()
  if (!musicInfo) return
  if (!(settingState.setting['common.xiaomusic_did'] || '').trim()) {
    await applyMute(false)
    return
  }
  if (musicInfo.id === lastPushedId && Date.now() - lastPushedAt < SAME_SONG_PUSH_GAP) return
  if (pushing) {
    pendingPush = true
    return
  }
  pushing = true
  await applyMute(true)
  try {
    await pushMusicToXiaomiSpeaker(musicInfo)
    lastPushedId = musicInfo.id
    lastPushedAt = Date.now()
    if (!playerState.isPlay) await stopXiaomiSpeaker(true)
    log.info(`XIAOAI cast_push music="${musicInfo.name}" source=${musicInfo.source}`)
  } catch (error: unknown) {
    log.warn(`XIAOAI cast_push_failed music="${musicInfo.name}" reason=${errorMessage(error)}`)
    await applyMute(false)
    if (Date.now() - lastFailureToastAt > 10_000) {
      lastFailureToastAt = Date.now()
      toast(`小爱协同推送失败：${errorMessage(error)}`)
    }
  } finally {
    pushing = false
    if (pendingPush) {
      pendingPush = false
      void pushCurrent()
    }
  }
}

const syncPlaylistToSpeaker = async (): Promise<void> => {
  const listId = playerState.playInfo.playerListId
  const songs = listId ? getListMusicSync(listId) : []
  if (!songs.length) {
    toast(global.i18n.t('xiaomusic_cast_no_songs'))
    return
  }
  const currentId = unwrapCurrentMusic()?.id
  let index = currentId ? songs.findIndex((song) => song.id === currentId) : 0
  if (index < 0) index = 0
  await applyMute(true)
  try {
    await playlistService.pushPlaylistToSpeaker(songs as LX.Music.MusicInfo[], '', index)
    const pushed = playlistService.getCurrent()
    lastPushedId = pushed?.song.musicInfo.id ?? ''
    lastPushedAt = Date.now()
    if (!playerState.isPlay) await stopXiaomiSpeaker(true)
    toast(global.i18n.t('xiaomusic_cast_pushed', { n: songs.length }))
  } catch (error: unknown) {
    log.warn(`XIAOAI cast_sync_failed total=${songs.length} reason=${errorMessage(error)}`)
    toast(global.i18n.t('xiaomusic_push_fail') + errorMessage(error))
    await applyMute(false)
  }
}

export const captureSpeakerVolume = async (): Promise<number> => {
  const saved = Number(settingState.setting['common.xiaomi_volume'])
  if (Number.isFinite(saved) && saved >= 0) return Math.round(saved)
  try {
    const status = await fetchXiaomiPlayerStatus()
    const current = Number(status?.volume)
    if (Number.isFinite(current) && current >= 0) {
      updateSetting({ 'common.xiaomi_volume': Math.round(current) })
      log.info(`XIAOAI cast_volume_capture volume=${Math.round(current)}`)
      return Math.round(current)
    }
  } catch (error: unknown) {
    log.warn(`XIAOAI cast_volume_capture_failed reason=${errorMessage(error)}`)
  }
  return -1
}

const restoreSpeakerVolume = async (): Promise<void> => {
  const volume = await captureSpeakerVolume()
  if (volume < 0) return
  await setXiaomiVolume(volume, true)
  log.info(`XIAOAI cast_volume_restore volume=${volume}`)
}

export const setCastEnabled = async (value: boolean): Promise<boolean> => {
  if (value) {
    const did = (settingState.setting['common.xiaomusic_did'] || '').trim()
    if (!did) {
      toast(global.i18n.t('xiaomusic_no_did'))
      return false
    }
  }
  if (value === active) return true
  active = value
  playlistService.setAppDelegated(value)
  if (value) {
    await restoreSpeakerVolume()
    await syncPlaylistToSpeaker()
  } else {
    playlistService.clearPlaylist()
    await stopXiaomiSpeaker(true)
    await applyMute(false)
  }
  log.info(`XIAOAI cast_mode_switch enabled=${value}`)
  return true
}

export const playSongsViaAppPlayer = async (
  songs: LX.Music.MusicInfo[],
  name: string,
  index = 0,
  listId?: string
): Promise<boolean> => {
  if (!active) return false
  if (!listId && !songs.length) return false
  try {
    if (listId) {
      await appPlayer().playList(listId, index)
      return true
    }
    await setTempList(CAST_TEMP_LIST_ID, songs as LX.Music.MusicInfoOnline[])
    await appPlayer().playList(LIST_IDS.TEMP, index)
    log.info(`XIAOAI cast_play_via_app name="${name}" total=${songs.length} index=${index}`)
    return true
  } catch (error: unknown) {
    log.warn(`XIAOAI cast_play_via_app_failed name="${name}" reason=${errorMessage(error)}`)
    return false
  }
}

export const playSingleViaAppPlayer = async (musicInfo: LX.Music.MusicInfo): Promise<boolean> => {
  if (!active) return false
  try {
    const hasCurrent = !!playerState.playMusicInfo.musicInfo
    addTempPlayList([{ listId: playerState.playMusicInfo.listId, musicInfo, isTop: true }])
    if (hasCurrent) await appPlayer().playNext()
    return true
  } catch (error: unknown) {
    log.warn(
      `XIAOAI cast_play_single_failed music="${musicInfo.name}" reason=${errorMessage(error)}`
    )
    return false
  }
}

export const getAppPlayerNowPlaying = (): { name: string; index: number; total: number } | null => {
  const musicInfo = unwrapCurrentMusic()
  if (!musicInfo) return null
  const listId = playerState.playInfo.playerListId
  const songs = listId ? getListMusicSync(listId) : []
  const index = songs.findIndex((song) => song.id === musicInfo.id)
  return { name: musicInfo.name, index: index < 0 ? 0 : index, total: songs.length }
}

export const setAppPlayerPaused = async (paused: boolean): Promise<boolean> => {
  if (!active) return false
  const player = appPlayer()
  if (paused) await player.pause()
  else player.play()
  return true
}

const handleMusicChanged = () => {
  if (!active) return
  void pushCurrent()
}

const handlePlayStateChanged = (isPlay: boolean) => {
  if (!active) return
  const musicId = unwrapCurrentMusic()?.id
  if (!musicId || musicId !== lastPushedId) return
  if (isPlay) {
    if (isXiaomiSpeakerPaused()) void resumeXiaomiSpeaker(true)
  } else if (!isXiaomiSpeakerPaused()) {
    void stopXiaomiSpeaker(true)
  }
}

const handleSeek = (time: number) => {
  if (!active || !lastPushedId) return
  void seekXiaomiSpeaker(time).catch((error: unknown) => {
    const message = errorMessage(error)
    log.warn(`XIAOAI cast_seek_failed music=${lastPushedId} target=${time} reason=${message}`)
    if (lastSeekErrorId === lastPushedId) return
    lastSeekErrorId = lastPushedId
    toast(message)
  })
}

export const initCast = () => {
  if (bound) return
  bound = true
  global.app_event.on('musicToggled', handleMusicChanged)
  global.state_event.on('playStateChanged', handlePlayStateChanged)
  global.app_event.on('setProgress', handleSeek)
  if (settingState.setting['common.xiaoai_cast'] === true) {
    active = true
    playlistService.setAppDelegated(true)
    void applyMute(true)
  }
}
