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
import { handleGetOnlinePicUrl, findOnlineCoverUrl, logLyricInfo, NO_LYRIC_ERROR_MESSAGE } from './utils'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { getLogFilter } from '@/utils/debugLog'
import { convertAbsoluteWordLyric } from '@/plugins/lyricWord'
import { isQmcRef, isQmcRelayUrl, qmcRequestContextOf, resolvePlayableUrl } from '@/core/qmc'

export { handleGetOnlinePicUrl, findOnlineCoverUrl }

const isNoLyricError = (err: unknown): boolean =>
  err instanceof Error && err.message === NO_LYRIC_ERROR_MESSAGE

const buildNoLyricInfo = (): LX.Player.LyricInfo => {
  const emptyLyricInfo: LX.Music.LyricInfo = { lyric: '', tlyric: '', rlyric: '', lxlyric: '' }
  return {
    ...emptyLyricInfo,
    lyric: `[00:00.000]${global.i18n.t('lyric__no_lyric')}`,
    rawlrcInfo: emptyLyricInfo,
  }
}

type GetMusicUrlParams = {
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  isRefresh?: boolean
  quality?: LX.Quality
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
  isPreload?: boolean
  silent?: boolean
}

const resolveRawMusicUrl = async ({
  musicInfo,
  quality,
  isRefresh = false,
  onToggleSource,
  allowToggleSource,
  isPreload = false,
  silent = false,
}: GetMusicUrlParams): Promise<string> => {
  if ('progress' in musicInfo) {
    return getDownloadMusicUrl({ musicInfo, isRefresh, onToggleSource, allowToggleSource })
  } else if (musicInfo.source == 'local') {
    if (isOneDriveMusicInfo(musicInfo)) {
      return getOneDriveMusicUrl({ musicInfo: musicInfo as LX.OneDrive.MusicInfo, isRefresh })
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

const qmcRequestContext = (musicInfo: GetMusicUrlParams['musicInfo']) => {
  const source =
    'progress' in musicInfo
      ? (musicInfo as LX.Download.ListItem).metadata?.musicInfo?.source
      : musicInfo.source
  return qmcRequestContextOf(source)
}

export const getMusicUrl = async (params: GetMusicUrlParams): Promise<string> => {
  const url = await resolveRawMusicUrl(params)
  if (!url || (!isQmcRef(url) && !isQmcRelayUrl(url))) return url
  // 所有取址链路（播放 / 预加载 / 下载 / 音源测试）都从这里出门，
  // 统一换成本地流式解密地址，避免任何一处再把加密流交给播放器。
  // 已经是中继地址的再走一遍，是为了补上音源对应的 Referer（QQ CDN 缺它会 403）。
  const playable = await resolvePlayableUrl(url, qmcRequestContext(params.musicInfo))
  return playable || url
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
  if ('progress' in musicInfo) {
    return getDownloadPicUrl({ musicInfo, isRefresh, listId, onToggleSource })
  } else if (musicInfo.source == 'local') {
    if (isOneDriveMusicInfo(musicInfo)) {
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
  let lyricInfo: LX.Player.LyricInfo
  let route: 'download' | 'local' | 'onedrive' | 'online'
  if ('progress' in musicInfo) {
    route = 'download'
    lyricInfo = await getDownloadLyricInfo({ musicInfo, isRefresh, onToggleSource })
  } else if (musicInfo.source == 'local') {
    if (isOneDriveMusicInfo(musicInfo)) {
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
    try {
      lyricInfo = await getOnlineLyricInfo({ musicInfo, isRefresh, onToggleSource })
    } catch (err) {
      if (isNoLyricError(err)) {
        if (getLogFilter('lyric')) {
          console.log(
            `[LYRIC][parse] no_lyric_placeholder | source=${musicInfo.source} id=${musicInfo.id}`
          )
        }
        return buildNoLyricInfo()
      }
      throw err
    }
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
  logLyricInfo(
    `fetch_done(${route})`,
    'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo,
    result
  )
  return result
}
