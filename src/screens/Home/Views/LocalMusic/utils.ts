import RNFetchBlob from 'rn-fetch-blob'
import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import settingState from '@/store/setting/state'
import { LOCAL_MUSIC_LIST_ID } from './config'
import type { LocalSong } from './types'

export const getLocalDownloadDir = (): string => {
  const custom = settingState.setting['download.path']
  if (custom) return custom
  return `${RNFetchBlob.fs.dirs.MusicDir}/LX-X Music`
}

export const toMusicInfo = (song: LocalSong): LX.Music.MusicInfoLocal => {
  const path = song.path
  const dot = path.lastIndexOf('.')
  return {
    id: song.id,
    name: song.name,
    singer: song.singer,
    source: 'local',
    interval: song.duration ? formatDuration(song.duration) : null,
    meta: {
      albumName: song.album,
      filePath: path,
      songId: path,
      picUrl: song.picUrl,
      ext: dot >= 0 ? path.substring(dot + 1) : '',
      quality: song.quality,
    },
  }
}

export const isLocalMusicInfo = (musicInfo?: LX.Music.MusicInfo | LX.Download.ListItem | null) => {
  if (!musicInfo) return false
  const info = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  return info.source === 'local' && !(info.meta as Partial<LX.OneDrive.MusicInfo['meta']>).oneDrive
}

export const playSongs = async (songs: LocalSong[], index: number) => {
  const list = songs.map(toMusicInfo)
  await setTempList(LOCAL_MUSIC_LIST_ID, list)
  void playList(LIST_IDS.TEMP, index)
}

export const formatDuration = (sec: number): string => {
  if (!sec || sec < 0) return '--:--'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export const formatFileSize = (bytes: number): string => {
  if (!bytes || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = bytes / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(2)} ${units[i]}`
}

export const formatDateTime = (ts: number): string => {
  if (!ts || isNaN(ts)) return ''
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const filterLocalSongs = (
  songs: LocalSong[],
  keyword: string,
  fuzzy = false
): LocalSong[] => {
  const textLower = keyword.trim().toLowerCase()
  if (!textLower) return songs
  if (!fuzzy) {
    return songs.filter(
      (song) =>
        song.name.toLowerCase().includes(textLower) ||
        (song.singer ?? '').toLowerCase().includes(textLower) ||
        (song.album ?? '').toLowerCase().includes(textLower)
    )
  }
  const regex = new RegExp(
    textLower
      .split('')
      .map((c) => c.replace(/[.*+?^${}()|[\]\\]/, '\\$&'))
      .join('.*'),
    'i'
  )
  return songs.filter((song) => regex.test(`${song.name}${song.singer}${song.album}`))
}
