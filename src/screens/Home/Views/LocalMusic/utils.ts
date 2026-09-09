// 本地音乐库共享工具：歌曲转换 + 播放队列切换 + 格式化
import RNFetchBlob from 'rn-fetch-blob'
import { setTempList } from '@/core/list'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import settingState from '@/store/setting/state'
import { LOCAL_MUSIC_LIST_ID } from './config'
import type { LocalSong } from './types'

/**
 * 软件自身下载目录（download.path 设置；空则默认 Music/LX-X Music）
 * ⚠️ 必须与下载模块（core/download.ts）用同一个库同一个常量：
 *    RNFetchBlob.fs.dirs.MusicDir —— react-native-fs 的 RNFS.MusicDirectoryPath 运行时为 undefined，
 *    曾导致扫描路径拼成 "undefined/LX-X Music" 扫不到任何歌（2026-08-04 热更新 bug 根因）
 */
export const getLocalDownloadDir = (): string => {
  const custom = settingState.setting['download.path']
  if (custom) return custom
  return `${RNFetchBlob.fs.dirs.MusicDir}/LX-X Music`
}

/** LocalSong → 播放器可用的本地音乐信息 */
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

/** 判断是否为本地音乐（source=local 且非 OneDrive） */
export const isLocalMusicInfo = (musicInfo?: LX.Music.MusicInfo | LX.Download.ListItem | null) => {
  if (!musicInfo) return false
  const info = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  return info.source === 'local' && !(info.meta as Partial<LX.OneDrive.MusicInfo['meta']>).oneDrive
}

/**
 * 点击单曲播放：把当前分类的全部歌曲设为播放队列，从 index 开始播
 * （文件夹/专辑/歌手详情页复用同一逻辑）
 */
export const playSongs = async (songs: LocalSong[], index: number) => {
  const list = songs.map(toMusicInfo)
  await setTempList(LOCAL_MUSIC_LIST_ID, list)
  void playList(LIST_IDS.TEMP, index)
}

/** 秒 → mm:ss */
export const formatDuration = (sec: number): string => {
  if (!sec || sec < 0) return '--:--'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

/** 字节 → 可读大小（B/KB/MB/GB，保留 2 位小数） */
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

/** 毫秒时间戳 → 'YYYY-MM-DD HH:mm'（0 或非法返回 ''） */
export const formatDateTime = (ts: number): string => {
  if (!ts || isNaN(ts)) return ''
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
