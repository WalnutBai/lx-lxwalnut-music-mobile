import { saveLyric, saveMusicUrl, getPlayerLyric } from '@/utils/data'
import { updateListMusics } from '@/core/list'
import {
  buildLyricInfo,
  getCachedLyricInfo,
  getOnlineOtherSourceLyricByLocal,
  getOnlineOtherSourceLyricInfo,
  getOnlineOtherSourceMusicUrl,
  getOnlineOtherSourceMusicUrlByLocal,
  getOnlineOtherSourcePicByLocal,
  getOnlineOtherSourcePicUrl,
  getOtherSource,
} from './utils'
import { getLocalFilePath } from '@/utils/music'
import { readLyric, readPic } from '@/utils/localMediaMetadata'
import { stat, existsFile, mkdir, writeFile } from '@/utils/fs'
import { requestStoragePermission } from '@/utils/tools'
import { searchMusic } from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'
import settingState from '@/store/setting/state'
import RNFetchBlob from 'rn-fetch-blob'
import { btoa } from 'react-native-quick-base64'
import playerState from '@/store/player/state'

let webDAVModule: typeof import('@/core/webdavMusic/drive') | null = null
let webDAVLog: {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
} | null = null

const loadWebDAVModule = async () => {
  if (!webDAVModule) {
    webDAVModule = await import('@/core/webdavMusic/drive')
    const logger = await import('@/core/webdavMusic/logger')
    webDAVLog = logger.webDAVLog
  }
  return webDAVModule
}

const getOtherSourceByLocal = async <T>(
  musicInfo: LX.Music.MusicInfoLocal,
  handler: (infos: LX.Music.MusicInfoOnline[]) => Promise<T>
) => {
  let result: LX.Music.MusicInfoOnline[] = []

  const tryHandler = async (sources: LX.Music.MusicInfoOnline[]) => {
    if (sources.length) {
      try {
        return await handler(sources)
      } catch {}
    }
    return null
  }

  result = await getOtherSource(musicInfo)
  const handlerResult = await tryHandler(result)
  if (handlerResult !== null) return handlerResult

  if (musicInfo.name.includes('-')) {
    const [name, singer] = musicInfo.name.split('-').map((val) => val.trim())
    result = await getOtherSource(
      {
        ...musicInfo,
        name,
        singer,
      },
      true
    )
    const handlerResult1 = await tryHandler(result)
    if (handlerResult1 !== null) return handlerResult1

    result = await getOtherSource(
      {
        ...musicInfo,
        name: singer,
        singer: name,
      },
      true
    )
    const handlerResult2 = await tryHandler(result)
    if (handlerResult2 !== null) return handlerResult2
  }

  let fileName =
    (await stat(musicInfo.meta.filePath).catch(() => ({ name: null }))).name ??
    musicInfo.meta.filePath.split(/\/|\\/).at(-1)
  if (fileName) {
    fileName = fileName.substring(0, fileName.lastIndexOf('.'))
    if (fileName != musicInfo.name) {
      if (fileName.includes('-')) {
        const [name, singer] = fileName.split('-').map((val) => val.trim())
        result = await getOtherSource(
          {
            ...musicInfo,
            name,
            singer,
          },
          true
        )
        const handlerResult3 = await tryHandler(result)
        if (handlerResult3 !== null) return handlerResult3

        result = await getOtherSource(
          {
            ...musicInfo,
            name: singer,
            singer: name,
          },
          true
        )
        const handlerResult4 = await tryHandler(result)
        if (handlerResult4 !== null) return handlerResult4
      } else {
        result = await getOtherSource(
          {
            ...musicInfo,
            name: fileName,
            singer: '',
          },
          true
        )
        const handlerResult5 = await tryHandler(result)
        if (handlerResult5 !== null) return handlerResult5
      }
    }
  }

  const fuzzyResults = await searchMusic({
    name: musicInfo.name,
    singer: '',
    source: '',
  })

  if (fuzzyResults.length > 0) {
    const allOnlineResults: LX.Music.MusicInfoOnline[] = []
    for (const source of fuzzyResults) {
      allOnlineResults.push(
        ...source.list.map((s) => toNewMusicInfo(s) as LX.Music.MusicInfoOnline)
      )
    }

    const sortedResults = allOnlineResults.sort((a, b) => {
      const name = musicInfo.name.toLowerCase()
      const aMatch = a.name.toLowerCase().includes(name) || name.includes(a.name.toLowerCase())
      const bMatch = b.name.toLowerCase().includes(name) || name.includes(b.name.toLowerCase())
      if (aMatch && !bMatch) return -1
      if (!aMatch && bMatch) return 1
      return 0
    })

    const handlerResult6 = await tryHandler(sortedResults)
    if (handlerResult6 !== null) return handlerResult6
  }

  throw new Error('source not found')
}

const downloadWebDAVMusic = async (musicInfo: LX.WebDAV.MusicInfo): Promise<string> => {
  const module = await loadWebDAVModule()
  const { getWebDAVDownloadUrl, updateWebDAVMusicMeta } = module
  const { downloadFile } = await import('@/utils/fs')
  const { readMetadata } = await import('@/utils/localMediaMetadata')

  const hasPermission = await requestStoragePermission()
  if (!hasPermission) {
    throw new Error('没有存储权限，无法下载音乐')
  }

  const downloadUrl = await getWebDAVDownloadUrl(musicInfo)

  const downloadDir =
    settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'

  const fileName = musicInfo.meta.fileName

  let filePath = `${downloadDir}/${fileName}`

  if (downloadPromises.has(filePath)) {
    return downloadPromises.get(filePath)!
  }

  if (await existsFile(filePath)) {
    return filePath
  }

  webDAVLog?.info('downloadWebDAVMusic: starting new download', { musicId: musicInfo.id, fileName })
  const downloadPromise = (async () => {
    try {
      await mkdir(downloadDir)

      const username = settingState.setting['sync.webdav.username']
      const password = settingState.setting['sync.webdav.password']
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36',
      }
      if (username && password) {
        headers['Authorization'] = 'Basic ' + btoa(`${username}:${password}`)
      }

      await downloadFile(downloadUrl, filePath, { headers }).promise

      webDAVLog?.info('downloadWebDAVMusic: download completed successfully', {
        musicId: musicInfo.id,
        fileName,
      })

      const fileMetadata = await readMetadata(filePath).catch(() => null)

      const updates: Record<string, any> = { filePath }

      if (fileMetadata) {
        if (fileMetadata.albumName) {
          updates.albumName = fileMetadata.albumName
        }
        if (fileMetadata.name && !musicInfo.name) {
          updates.name = fileMetadata.name
        }
        if (fileMetadata.singer && !musicInfo.singer) {
          updates.singer = fileMetadata.singer
        }
      }

      await updateWebDAVMusicMeta(musicInfo.id, updates)

      await readEmbeddedCoverAndSave(musicInfo, filePath, updateWebDAVMusicMeta)

      if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
        const playerAction = await import('@/store/player/action')
        const updatedMusicInfo = { ...playerState.playMusicInfo.musicInfo }
        if (updatedMusicInfo && updatedMusicInfo.meta) {
          updatedMusicInfo.meta.filePath = filePath
        }
        playerAction.default.setPlayMusicInfo(
          playerState.playMusicInfo.listId,
          updatedMusicInfo,
          playerState.playMusicInfo.isTempPlay
        )
      }

      return filePath
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      const errorStack = error instanceof Error ? error.stack : ''
      webDAVLog?.error('downloadWebDAVMusic: error occurred', {
        message: errorMessage,
        stack: errorStack,
        errorType: error?.constructor?.name,
        errorString: String(error),
      })
      throw error
    } finally {
      downloadPromises.delete(filePath)
    }
  })()

  downloadPromises.set(filePath, downloadPromise)
  return downloadPromise
}

const downloadPromises = new Map<string, Promise<string>>()

const readEmbeddedCoverAndSave = async (
  musicInfo: LX.WebDAV.MusicInfo,
  filePath: string,
  updateWebDAVMetaFn: typeof import('@/core/webdavMusic/drive').updateWebDAVMusicMeta
) => {
  try {
    const picPath = await readPic(filePath)
    if (picPath) {
      const updatedPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
      await updateWebDAVMetaFn(musicInfo.id, { picUrl: updatedPicUrl })

      if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
        global.app_event.picUpdated()
      }
    }
  } catch (error) {
    webDAVLog?.warn('readEmbeddedCoverAndSave: failed to read embedded cover', { error })
  }
}

export const getMusicUrl = async ({
  musicInfo,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
}): Promise<string> => {
  // WebDAV 直链流式播放：始终返回 HTTP URL，不受 isRefresh 影响
  const isWebDAV = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
  if (isWebDAV) {
    const module = await loadWebDAVModule()
    const streamUrl = await module.getWebDAVDownloadUrl(musicInfo as LX.WebDAV.MusicInfo)
    webDAVLog?.info('getMusicUrl: WebDAV 直链播放', { streamUrl })
    return streamUrl
  }

  if (!isRefresh) {
    const path = await getLocalFilePath(musicInfo)
    if (path) return path
  }

  try {
    return await getOnlineOtherSourceMusicUrlByLocal(musicInfo, isRefresh).then(
      ({ url, quality, isFromCache }) => {
        if (!isFromCache) void saveMusicUrl(musicInfo, quality, url)
        return url
      }
    )
  } catch {}

  if (!allowToggleSource) throw new Error('failed')

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourceMusicUrl({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(
      ({
        url,
        quality: targetQuality,
        qualityDeclared,
        musicInfo: targetMusicInfo,
        isFromCache,
      }) => {
        // saveLyric(musicInfo, data.lyricInfo)
        if (!isFromCache && qualityDeclared) void saveMusicUrl(targetMusicInfo, targetQuality, url)

        return url
      }
    )
  })
}

export const getPicUrl = async ({
  musicInfo,
  listId,
  isRefresh,
  skipFilePic,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  listId?: string | null
  isRefresh: boolean
  skipFilePic?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  const isWebDAVMusic = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true

  if (!isRefresh && !skipFilePic) {
    if (isWebDAVMusic) {
      // 流式播放模式：不读取本地文件，直接使用已缓存的 picUrl
      if (musicInfo.meta.picUrl) {
        return musicInfo.meta.picUrl
      }
      return ''
    }

    let pic = await readPic(musicInfo.meta.filePath).catch(() => null)
    if (pic) {
      if (pic.startsWith('/')) pic = `file://${pic}`
      return pic
    }

    // meta.picUrl 若指向 local-media-covers 下的缓存文件，则也是 readPic 自动生成的临时缓存，
    // 可能已经失效；不再回退到它，避免把失效缓存路径传给 Image 组件导致 ENOENT。
    if (musicInfo.meta.picUrl && !musicInfo.meta.picUrl.includes('local-media-covers'))
      return musicInfo.meta.picUrl
  }

  if (isWebDAVMusic) {
    webDAVLog?.info('getPicUrl: WebDAV music has no local cover, return empty (use manual fetch)')
    return ''
  }

  try {
    const result = await getOnlineOtherSourcePicByLocal(musicInfo)
    webDAVLog?.info('getPicUrl: fetched online cover', { url: result.url })
    return result.url
  } catch (err) {
    webDAVLog?.warn('getPicUrl: getOnlineOtherSourcePicByLocal failed', { err })
  }

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourcePicUrl({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(async ({ url, musicInfo: targetMusicInfo, isFromCache }) => {
      return url
    })
  })
}

const getMusicFileLyric = async (filePath: string) => {
  const lyric = await readLyric(filePath).catch(() => null)
  return lyric ? { lyric } : null
}
export const getLyricInfo = async ({
  musicInfo,
  isRefresh,
  skipFileLyric,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  skipFileLyric?: boolean
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  const isWebDAVMusic = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true

  if (!isRefresh && !skipFileLyric) {
    if (isWebDAVMusic) {
      // 流式播放模式：不读取本地文件，使用编辑歌词或缓存歌词
      const playerLyricInfo = await getPlayerLyric(musicInfo)
      if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
        return buildLyricInfo(playerLyricInfo)
      }

      const lyricInfo = await getCachedLyricInfo(musicInfo)
      if (lyricInfo?.lyric) {
        return buildLyricInfo(lyricInfo)
      }

      // 缓存也没有，在线获取
      try {
        return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(
          ({ lyricInfo, isFromCache }) => {
            if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
            return buildLyricInfo(lyricInfo)
          }
        )
      } catch (err) {
        webDAVLog?.warn('getLyricInfo: WebDAV music online lyric fetch failed', { err })
      }

      onToggleSource()
      return getOtherSourceByLocal(musicInfo, async (otherSource) => {
        return getOnlineOtherSourceLyricInfo({
          musicInfos: [...otherSource],
          onToggleSource,
          isRefresh,
        }).then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
          void saveLyric(musicInfo, lyricInfo)
          if (!isFromCache) void saveLyric(targetMusicInfo, lyricInfo)
          return buildLyricInfo(lyricInfo)
        })
      })
    }

    const playerLyricInfo = await getPlayerLyric(musicInfo)
    if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
      return buildLyricInfo(playerLyricInfo)
    }

    const rawlrcInfo = await getMusicFileLyric(musicInfo.meta.filePath)
    if (rawlrcInfo) return buildLyricInfo(rawlrcInfo)

    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo?.lyric) return buildLyricInfo(lyricInfo)
  }

  try {
    return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(
      ({ lyricInfo, isFromCache }) => {
        if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
        return buildLyricInfo(lyricInfo)
      }
    )
  } catch {}

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourceLyricInfo({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
      void saveLyric(musicInfo, lyricInfo)

      if (isFromCache) return buildLyricInfo(lyricInfo)
      void saveLyric(targetMusicInfo, lyricInfo)

      return buildLyricInfo(lyricInfo)
    })
  })
}
