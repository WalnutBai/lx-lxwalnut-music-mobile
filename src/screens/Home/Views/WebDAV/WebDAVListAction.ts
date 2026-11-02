import {
  getWebDAVConfig,
  updateWebDAVMusicMeta,
  getWebDAVDownloadUrl,
  saveWebDAVConfig,
} from '@/core/webdavMusic/drive'
import { downloadFile, existsFile, mkdir } from '@/utils/fs'
import RNFetchBlob from 'rn-fetch-blob'
import { toast, clipboardWriteText, requestStoragePermission } from '@/utils/tools'
import settingState from '@/store/setting/state'

import { btoa } from 'react-native-quick-base64'

import { webDAVLog } from '@/core/webdavMusic/logger'
import { readPic, readMetadata } from '@/utils/localMediaMetadata'
import { findOnlineCoverUrl } from '@/core/music'

const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36',
  }
  const username = settingState.setting['sync.webdav.username']
  const password = settingState.setting['sync.webdav.password']
  if (username && password) {
    headers['Authorization'] = 'Basic ' + btoa(`${username}:${password}`)
  }
  return headers
}

const parsePathForName = (filePath: string) => ({
  ext: filePath.split('.').pop()?.toLowerCase() || '',
  nameWithoutExt: filePath.substring(0, filePath.lastIndexOf('.')),
  fileName: filePath.split('/').pop() || '',
})

const chunk = <T>(arr: T[], size: number): T[][] => {
  const result: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    result.push(arr.slice(i, i + size))
  }
  return result
}

export const handleWebDAVBatchDownload = async (
  songs: LX.WebDAV.MusicInfo[],
  onProgress?: (current: number, total: number, currentSong: string) => void
): Promise<string[]> => {
  const hasPermission = await requestStoragePermission()
  if (!hasPermission) {
    toast(global.i18n.t('storage_permission_required'), 'long')
    return []
  }

  const downloadDir = getDefaultDownloadDir()
  const downloadedPaths: string[] = []

  try {
    await mkdir(downloadDir)

    const headers = getAuthHeaders()

    let currentIndex = 0
    for (const musicInfo of songs) {
      currentIndex++
      const fileName = musicInfo.meta.fileName
      const filePath = `${downloadDir}/${fileName}`

      if (onProgress) {
        onProgress(currentIndex, songs.length, fileName)
      }

      const fileExists = await existsFile(filePath)

      if (musicInfo.meta.filePath && !fileExists) {
        await updateWebDAVMusicMeta(musicInfo.id, { filePath: undefined })
      }

      if (fileExists) {
        downloadedPaths.push(filePath)

        await updateWebDAVMusicMeta(musicInfo.id, { filePath })
        continue
      }

      try {
        const downloadUrl = await getWebDAVDownloadUrl(musicInfo)

        await downloadFile(downloadUrl, filePath, { headers }).promise

        const fileMetadata = await readMetadata(filePath).catch(() => null)

        const updates: Record<string, any> = { filePath }

        if (fileMetadata) {
          if (fileMetadata.albumName) updates.albumName = fileMetadata.albumName
          if (fileMetadata.name && !musicInfo.name) updates.name = fileMetadata.name
          if (fileMetadata.singer && !musicInfo.singer) updates.singer = fileMetadata.singer
        }

        await updateWebDAVMusicMeta(musicInfo.id, updates)

        const picPath = await readPic(filePath).catch(() => null)
        if (picPath) {
          const newPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
          await updateWebDAVMusicMeta(musicInfo.id, { picUrl: newPicUrl })
        }

        downloadedPaths.push(filePath)
      } catch (error: any) {
        webDAVLog.error('handleWebDAVBatchDownload: download failed', {
          fileName,
          error: error.message,
        })
      }
    }

    return downloadedPaths
  } catch (error: any) {
    webDAVLog.error('handleWebDAVBatchDownload: batch download failed', { error: error.message })
    throw error
  }
}

const getDefaultDownloadDir = () => {
  const downloadPath = settingState.setting['download.path']
  if (downloadPath && typeof downloadPath === 'string' && downloadPath.trim()) {
    return downloadPath.trim()
  }
  return RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'
}

const buildLocalMusicInfo = (
  filePath: string,
  metadata: Awaited<ReturnType<typeof readMetadata>>,
  picPath: string | null
): LX.Music.MusicInfoLocal => {
  const { nameWithoutExt, fileName } = parsePathForName(filePath)
  return {
    id: `local_${filePath}`,
    name: metadata.name || nameWithoutExt,
    singer: metadata.singer || '',
    albumName: metadata.albumName || '',
    interval: metadata.duration ? `${metadata.duration}s` : '',
    source: 'local' as const,
    meta: {
      picUrl: picPath ? (picPath.startsWith('/') ? `file://${picPath}` : picPath) : '',
      filePath,
      fileName,
    },
  } as LX.Music.MusicInfoLocal
}

const buildLocalMusicInfoByFilePath = (filePath: string): LX.Music.MusicInfoLocal => {
  const { nameWithoutExt, fileName } = parsePathForName(filePath)
  return {
    id: `local_${filePath}`,
    name: nameWithoutExt,
    singer: '',
    albumName: '',
    interval: '',
    source: 'local' as const,
    meta: {
      picUrl: '',
      fileName,
    },
  } as LX.Music.MusicInfoLocal
}

export const handleWebDAVDownload = async (
  musicInfo: LX.WebDAV.MusicInfo
): Promise<string | undefined> => {
  const downloadDir = getDefaultDownloadDir()
  const fileName = musicInfo.meta.fileName

  if (!fileName) {
    toast(global.i18n.t('file_name_unavailable'))
    return undefined
  }

  const filePath = `${downloadDir}/${fileName}`
  const exists = await existsFile(filePath).catch(() => false)

  if (!exists) {
    try {
      const headers = getAuthHeaders()

      const downloadUrl = await getWebDAVDownloadUrl(musicInfo)
      await mkdir(downloadDir)
      await downloadFile(downloadUrl, filePath, { headers }).promise

      const fileMetadata = await readMetadata(filePath).catch(() => null)
      const updates: Record<string, any> = { filePath }
      if (fileMetadata) {
        if (fileMetadata.albumName) updates.albumName = fileMetadata.albumName
        if (fileMetadata.name && !musicInfo.name) updates.name = fileMetadata.name
        if (fileMetadata.singer && !musicInfo.singer) updates.singer = fileMetadata.singer
      }
      await updateWebDAVMusicMeta(musicInfo.id, updates)
    } catch (error: any) {
      webDAVLog.error('handleWebDAVDownload: download failed', { fileName, error: error.message })
      toast(global.i18n.t('download_failed_colon', { message: error.message }), 'long')
      return undefined
    }
  }

  try {
    const picPath = await readPic(filePath).catch(() => null)
    if (picPath) {
      const newPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
      await updateWebDAVMusicMeta(musicInfo.id, { picUrl: newPicUrl })
      return newPicUrl
    }
  } catch {
    // ignore
  }

  return undefined
}

export const handleFetchWebDAVPicFromOnline = async (
  musicInfo: LX.WebDAV.MusicInfo
): Promise<string | undefined> => {
  const coverUrl = await findOnlineCoverUrl({
    name: musicInfo.name || '',
    singer: musicInfo.singer || '',
    albumName: musicInfo.meta.albumName || '',
    interval: musicInfo.interval || '',
  })
  if (!coverUrl) return undefined

  await updateWebDAVMusicMeta(musicInfo.id, { picUrl: coverUrl })
  return coverUrl
}

export const handleWebDAVRemove = async (musicInfo: LX.WebDAV.MusicInfo): Promise<void> => {
  try {
    const config = await getWebDAVConfig()
    const songs = (config.songs || []).filter((s) => s.id !== musicInfo.id)
    await saveWebDAVConfig({ ...config, songs })
    toast(global.i18n.t('removed'))
  } catch (error: any) {
    webDAVLog.error('handleWebDAVRemove: failed', { error: error.message })
    toast(global.i18n.t('remove_failed_colon', { message: error.message }), 'long')
  }
}

export const handleWebDAVCopyName = (musicInfo: LX.WebDAV.MusicInfo): void => {
  const text = musicInfo.name || musicInfo.meta.fileName || ''
  if (!text) {
    toast(global.i18n.t('no_content_to_copy'))
    return
  }
  clipboardWriteText(text)
  toast(global.i18n.t('copied_to_clipboard'))
}
