import {
  getMusicUrl as getOnlineMusicUrl,
  getPicUrl as getOnlinePicUrl,
  getLyricInfo as getOnlineLyricInfo,
} from './online'
import {
  getMusicUrl as getDownloadMusicUrl,
  getPicUrl as getDownloadPicUrl,
  getLyricInfo as getDownloadLyricInfo,
} from './download'
import {
  getMusicUrl as getLocalMusicUrl,
  getPicUrl as getLocalPicUrl,
  getLyricInfo as getLocalLyricInfo,
} from './local'
import {
  getMusicUrl as getOneDriveMusicUrl,
  getPicUrl as getOneDrivePicUrl,
  getLyricInfo as getOneDriveLyricInfo,
} from '@/core/oneDrive/music'
import { handleGetOnlinePicUrl, findOnlineCoverUrl, logLyricInfo } from './utils'
import { convertAbsoluteWordLyric } from '@/plugins/lyricWord'

export { handleGetOnlinePicUrl, findOnlineCoverUrl }

export const getMusicUrl = async ({
  musicInfo,
  quality,
  isRefresh = false,
  onToggleSource,
  allowToggleSource,
  isPreload = false,
  silent = false,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  quality?: LX.Quality
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
  isPreload?: boolean
  silent?: boolean
}): Promise<string> => {
  const source = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.source : musicInfo.source
  if ('progress' in musicInfo) {
    return getDownloadMusicUrl({ musicInfo, isRefresh, onToggleSource, allowToggleSource })
  } else if (musicInfo.source == 'local') {
    if ('oneDrive' in musicInfo.meta) {
      return getOneDriveMusicUrl({ musicInfo: musicInfo as LX.OneDrive.MusicInfo, isRefresh })
    }
    if ('webdav' in musicInfo.meta && (musicInfo.meta as any).webdav) {
    }
    return getLocalMusicUrl({ musicInfo, isRefresh, onToggleSource, allowToggleSource })
  } else {
    return getOnlineMusicUrl({
      musicInfo,
      isRefresh,
      quality,
      onToggleSource,
      allowToggleSource,
      isPreload,
      silent,
    })
  }
}

export const getPicPath = async ({
  musicInfo,
  isRefresh = false,
  listId,
  onToggleSource,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  listId?: string | null
  isRefresh?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  const source = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.source : musicInfo.source
  if ('progress' in musicInfo) {
    return getDownloadPicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  } else if (musicInfo.source == 'local') {
    if ('oneDrive' in musicInfo.meta) {
      return getOneDrivePicUrl({ musicInfo: musicInfo as LX.OneDrive.MusicInfo, isRefresh, listId })
    }
    return getLocalPicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  } else {
    return getOnlinePicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  }
}

export const getLyricInfo = async ({
  musicInfo,
  isRefresh = false,
  onToggleSource,
}: {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  const source = 'progress' in musicInfo ? musicInfo.metadata.musicInfo.source : musicInfo.source
  let lyricInfo: LX.Player.LyricInfo
  let route: 'download' | 'local' | 'onedrive' | 'online'
  if ('progress' in musicInfo) {
    route = 'download'
    lyricInfo = await getDownloadLyricInfo({ musicInfo, isRefresh, onToggleSource })
  } else if (musicInfo.source == 'local') {
    if ('oneDrive' in musicInfo.meta) {
      route = 'onedrive'
      lyricInfo = await getOneDriveLyricInfo({
        musicInfo: musicInfo as LX.OneDrive.MusicInfo,
        isRefresh,
      })
    } else {
      route = 'local'
      lyricInfo = await getLocalLyricInfo({ musicInfo, isRefresh, onToggleSource })
    }
  } else {
    route = 'online'
    lyricInfo = await getOnlineLyricInfo({ musicInfo, isRefresh, onToggleSource })
  }

  let result = lyricInfo
  if (route === 'download' || route === 'local') {
    const converted = convertAbsoluteWordLyric(lyricInfo.lyric ?? '')
    if (converted) {
      result = {
        ...lyricInfo,
        lyric: converted.lyric,
        tlyric: lyricInfo.tlyric || converted.tlyric,
        lxlyric: converted.lxlyric,
      }
    }
  }
  logLyricInfo(`获取完成(${route})`, 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo, result)
  return result
}
