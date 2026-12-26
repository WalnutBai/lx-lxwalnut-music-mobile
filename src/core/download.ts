import RNFetchBlob from 'rn-fetch-blob'
import { Buffer } from 'buffer'
import { toMD5, toast, requestStoragePermission, confirmDialog } from '@/utils/tools'
import { getMusicUrl, getLyricInfo } from '@/core/music'
import { confirmQualityBySize, findSuspectedQualityBySize } from '@/core/music/urlValidator'
import {
  getFileExtension,
  getFileExtensionFromUrl,
  extractAudioExtensionFromUrl,
} from '@/screens/Home/Views/Mylist/MusicList/download/utils'
import { mergeLyrics } from '@/screens/Home/Views/Mylist/MusicList/download/lrcTool'
import { writeFile, unlink, existsFile } from '@/utils/fs'
import { writeAllMetadata, writeMetadata, writePic, writeLyric } from '@/utils/localMediaMetadata'
import settingState from '@/store/setting/state'
import downloadState from '@/store/download/state'
import downloadActions from '@/store/download/action'
import { filterFileName, sizeFormate } from '@/utils'
import { getPreferredQuality } from '@/core/music/utils'
import { getPicUrl } from '@/core/music/online'
import wySdk from '@/utils/musicSdk/wy'
import bilibiliSdk from '@/utils/musicSdk/bilibili'
import {
  getOneDriveConfig,
  getOneDriveDownloadFolder,
  uploadOneDriveFile,
} from '@/core/oneDrive/drive'
import { getValidOneDriveAuth } from '@/core/oneDrive/auth'
import { isWebDavConfigured, uploadWebDavFile } from '@/utils/webdav'

type DownloadTask = LX.Download.DownloadTask

const taskQueue: DownloadTask[] = []
const ABSOLUTE_MAX_CONCURRENT_DOWNLOADS = 3
const getMaxConcurrentDownloads = () => {
  const configured = parseInt(String(settingState.setting['download.concurrentCount'] || 1), 10)
  const valid = isNaN(configured) ? 1 : configured
  return Math.min(Math.max(1, valid), ABSOLUTE_MAX_CONCURRENT_DOWNLOADS)
}
let activeDownloadCount = 0
const activeDownloadTasks = new Map<string, any>()
const reuploadPaths = new Map<string, string>()

/*
 * Aggregate "all downloads finished" notice.
 *
 * Previously every task fired its own toast (a "downloading" line and a "finished" line, plus
 * "uploading" / "uploaded" for remote targets): a 20 song batch produced 40+ toasts. Toasts
 * swallow taps, and back-to-back toasts drop frames (user report 2026-11-06).
 *
 * Per song progress is silent now; a single toast fires only when the queue is fully drained
 * (no active task, nothing queued). `batchTaskIds` holds the tasks enqueued by this batch so
 * the final toast can count successes and failures; tasks the user removed or cleared while
 * the batch was running are filtered out.
 */
let batchTaskIds: string[] = []

const notifyQueueDrained = () => {
  if (activeDownloadCount > 0 || taskQueue.length > 0 || batchTaskIds.length === 0) return
  const ids = batchTaskIds
  batchTaskIds = []
  let done = 0
  let failed = 0
  for (const id of ids) {
    const task = downloadState.tasks.find((t) => t.id === id)
    // tasks the user removed or cleared mid-batch are not part of this round
    if (!task) continue
    if (task.status === 'completed') done++
    else failed++
  }
  // nothing succeeded: the error page already has the records, so no extra dialog
  if (done === 0) return
  toast(
    failed === 0 ? `全部下载完成（${done} 首）` : `下载结束：成功 ${done} 首，失败 ${failed} 首`,
    'short'
  )
}
const DOWNLOAD_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/107.0.0.0 Mobile Safari/537.36',
}
const WY_MEDIA_HEADERS = {
  'User-Agent': '',
}
const getDownloadHeaders = (task: DownloadTask) => {
  return task.musicInfo.source === 'wy' ? WY_MEDIA_HEADERS : DOWNLOAD_HEADERS
}
let currentDownloadTask: any | null = null
type DownloadTarget = 'local' | 'onedrive' | 'webdav' | 'wycloud'
type DuplicateDownloadMode = 'ask' | 'overwrite'

const COVER_MAX_BYTES = 8 * 1024 * 1024

const downloadCoverToFile = async (picUrl: string, picPath: string): Promise<void> => {
  const headResp = await fetch(picUrl, { method: 'HEAD' })
  const contentType = (headResp.headers.get('content-type') || '')
    .split(';')[0]
    .trim()
    .toLowerCase()
  if (contentType && !contentType.startsWith('image/')) {
    throw new Error(`封面 URL 非图片类型: ${contentType || '未知'}`)
  }
  const contentLength = parseInt(headResp.headers.get('content-length') || '0', 10)
  if (contentLength > COVER_MAX_BYTES) {
    throw new Error(`封面文件过大: ${contentLength} 字节`)
  }
  const resp = await fetch(picUrl)
  if (!resp.ok) throw new Error(`封面下载失败 HTTP ${resp.status}`)
  const buf = await resp.arrayBuffer()
  const base64 = Buffer.from(buf).toString('base64')
  await RNFetchBlob.fs.writeFile(picPath, base64, 'base64')
}

const getTaskTarget = (task: DownloadTask): DownloadTarget => task.target ?? 'local'

const getTaskAudioFileName = (task: DownloadTask) => {
  const fileExt = task.filePath.substring(task.filePath.lastIndexOf('.') + 1).toLowerCase()
  return `${task.fileName}.${fileExt || getFileExtension(task.quality, task.musicInfo.source)}`
}

const AUDIO_HEADER_BYTES = 16

// readStream 在这个版本的 rn-fetch-blob 里没有 close，提前退出也会把整个文件读完；
// slice 只拷前 16 字节，成本可以忽略。
const readFileHeader = async (filePath: string): Promise<Buffer> => {
  const tempPath = `${RNFetchBlob.fs.dirs.CacheDir}/lx_head_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}`
  try {
    await RNFetchBlob.fs.slice(filePath, tempPath, 0, AUDIO_HEADER_BYTES)
    const base64: string = await RNFetchBlob.fs.readFile(tempPath, 'base64')
    return typeof base64 === 'string' ? Buffer.from(base64, 'base64') : Buffer.alloc(0)
  } catch {
    return Buffer.alloc(0)
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}

const detectAudioExtension = (header: Buffer): string | null => {
  if (header.length < 12) return null
  const ascii = (start: number, end: number) => header.slice(start, end).toString('ascii')
  if (ascii(4, 8) === 'ftyp') return 'm4a'
  if (ascii(0, 4) === 'fLaC') return 'flac'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'wav'
  if (ascii(0, 4) === 'OggS') return 'ogg'
  if (ascii(0, 3) === 'ID3') return 'mp3'
  if (header[0] === 0xff && (header[1] & 0xe0) === 0xe0) {
    // Layer 位为 0 是 ADTS AAC，其余按 MPEG 音频帧处理
    return ((header[1] >> 1) & 0x03) === 0 ? 'aac' : 'mp3'
  }
  return null
}

/**
 * jaudiotagger 按扩展名挑选读写器：.mp3 里装着 m4a 数据时 AudioFileIO.read 直接抛异常，
 * 标签、封面、内嵌歌词会一起失败。下载完成后按真实文件头纠正一次扩展名，
 * 顺带也能修复插件接管后音质档位与实际容器不一致的情况。
 */
const ensureAudioFileExtension = async (filePath: string): Promise<string> => {
  if (!filePath || /^content:\/\//.test(filePath)) return filePath
  const header = await readFileHeader(filePath).catch(() => Buffer.alloc(0))
  const detected = detectAudioExtension(header)
  if (!detected) return filePath

  const lastDot = filePath.lastIndexOf('.')
  if (lastDot < 0) return filePath
  const currentExt = filePath.slice(lastDot + 1).toLowerCase()
  if (currentExt === detected) return filePath
  // mp4 与 m4a 是同一个容器，改名没有意义
  if ((currentExt === 'mp4' && detected === 'm4a') || (currentExt === 'm4a' && detected === 'mp4')) {
    return filePath
  }

  const dirEnd = filePath.lastIndexOf('/')
  const targetDir = dirEnd < 0 ? '.' : filePath.substring(0, dirEnd)
  const baseName = filePath.substring(dirEnd + 1, lastDot)
  try {
    const targetPath = await getUniqueDownloadFilePath(targetDir, baseName, detected)
    await RNFetchBlob.fs.mv(filePath, targetPath)
    await RNFetchBlob.fs.scanFile([{ path: targetPath }]).catch(() => {})
    console.log(
      `[DOWNLOAD][file] ext_fixed from=(${currentExt}) to=(${detected}) path=${targetPath}`
    )
    return targetPath
  } catch (e: any) {
    console.warn(`[DOWNLOAD][file] ext_fix_failed from=(${currentExt}) to=(${detected})`, e?.message)
    return filePath
  }
}

/**
 * Local sources are uploaded verbatim: the file already exists and its format has nothing to
 * do with the download quality setting. Only a readable extension is taken from the path.
 */
const getLocalSourceExtension = async (musicInfo: LX.Music.MusicInfo): Promise<string> => {
  const filePath = (musicInfo as LX.Music.MusicInfoLocal).meta?.filePath ?? ''
  const ext = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase()
  if (!/^[a-z0-9]{2,5}$/.test(ext)) return ''
  if (filePath.startsWith('content://')) return ext
  const plainPath = filePath.startsWith('file://') ? filePath.slice('file://'.length) : filePath
  return (await existsFile(plainPath).catch(() => false)) ? ext : ''
}

const isDownloadPathTaken = async (filePath: string) => {
  if (downloadState.tasks.some((task) => task.filePath === filePath)) return true
  return existsFile(filePath).catch(() => false)
}

const getUniqueDownloadFilePath = async (dir: string, fileName: string, extension: string) => {
  let index = 0
  let basePath = `${dir}/${fileName}`
  // A lyric sidecar is written or cleaned up alongside the audio file.
  while (await isDownloadPathTaken(`${basePath}.${extension}`) ||
    await isDownloadPathTaken(`${basePath}.lrc`)) {
    index += 1
    basePath = `${dir}/${fileName}_${index}`
  }
  return `${basePath}.${extension}`
}

const runDownloadTask = async (task: DownloadTask) => {
  console.log(
    `[DOWNLOAD][queue] start_task | id=${task.id} | name=${task.musicInfo.name} | source=${task.musicInfo.source} | quality=${task.quality} | active=${activeDownloadCount} | queue_left=${taskQueue.length}`
  )
  try {
    await startDownload(task)
  } catch (error: any) {
    console.error(
      `DOWN_QUEUE event=download_exception task_id=${task.id} error=${error?.message || error}`
    )
    const currentTask = downloadState.tasks.find((t) => t.id === task.id)
    if (currentTask && currentTask.status === 'paused') {
      console.log(`DOWN_QUEUE event=download_error_ignored reason=task_paused task_id=${task.id}`)
    } else {
      downloadActions.updateTask(task.id, { status: 'error', errorMsg: error.message })
    }
  } finally {
    activeDownloadCount--
    console.log(
      `[DOWNLOAD][queue] task_finished | id=${task.id} | active=${activeDownloadCount} | queue_left=${taskQueue.length}`
    )
    processQueue()
    // queue drained means this round is over: this is the only place the aggregate toast fires
    notifyQueueDrained()
  }
}

const processQueue = () => {
  const max = getMaxConcurrentDownloads()
  console.log(
    `[DOWNLOAD][queue] process_queue_triggered | active=${activeDownloadCount} | queue_len=${taskQueue.length} | max_concurrent=${max}`
  )
  while (activeDownloadCount < max && taskQueue.length > 0) {
    const task = taskQueue.shift()
    if (!task) break
    activeDownloadCount++
    void runDownloadTask(task)
  }
  if (activeDownloadCount >= max && taskQueue.length > 0) {
    console.log(`DOWN_QUEUE event=max_concurrency_reached max=${max} queued=${taskQueue.length}`)
  }
}

const startDownload = async (task: DownloadTask) => {
  console.log(
    `[DOWNLOAD][queue] start_download_enter | id=${task.id} | name=${task.musicInfo.name} | source=${task.musicInfo.source} | force_cookie=${task.isForceCookie}`
  )

  const initialTask = downloadState.tasks.find((t) => t.id === task.id)
  if (!initialTask || initialTask.isRemoteSynced || initialTask.status === 'paused') {
    return
  }

  downloadActions.updateTask(task.id, { status: 'downloading' })

  const target = getTaskTarget(task)
  const isRemote = target !== 'local'
  const cacheDir = RNFetchBlob.fs.dirs.CacheDir
  const localDir =
    settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'
  const downloadDir = isRemote ? cacheDir : localDir
  if (target === 'onedrive') {
    await getValidOneDriveAuth()
  } else if (target === 'webdav') {
    if (!isWebDavConfigured()) {
      toast('WebDAV 未配置，请在设置中填写 WebDAV 地址、用户名和密码', 'long')
      removeTask(task.id)
      return
    }
  } else if (target === 'wycloud' && !settingState.setting['common.wy_cookie']) {
    toast('未设置网易云 Cookie，请先登录网易云音乐', 'long')
    removeTask(task.id)
    return
  }

  let url: string = ''
  let headers: any = getDownloadHeaders(task)
  if (!reuploadPaths.has(task.id)) {
    if (task.musicInfo.source === 'bilibili') {
      try {
        const result = await bilibiliSdk.getMusicUrl(task.musicInfo, task.quality).promise
        url = result.url
        if (result.headers) {
          headers = result.headers
          console.log(`DOWNLOAD event=use_custom_headers source=bilibili`)
        }
      } catch (error: any) {
        // per song failure stays silent (a toast swallows taps and drops frames in batches);
        // the reason goes to the log and stays visible on the task row / error page
        console.error(`[DOWNLOAD] get_url_failed | id=${task.id} | ${error?.message ?? error}`)
        removeTask(task.id)
        return
      }
    } else {
      url = await getMusicUrl({ musicInfo: task.musicInfo, quality: task.quality, isRefresh: true })
    }
    // }
  }

  const isBilibiliSource = task.musicInfo.source === 'bilibili'
  let finalFilePath = task.filePath

  console.log(
    `[DOWNLOAD][queue] url_acquired | id=${task.id} | url_valid=${!!url} | url=${url ? url : '(empty)'}`
  )

  const currentTask = downloadState.tasks.find((t) => t.id === task.id)
  if (!currentTask || currentTask.isRemoteSynced || currentTask.status === 'paused') {
    return
  }

  // 只认 URL 里真实存在的扩展名；汽水这类无扩展名的直链必须保留任务里按音质算出的容器
  const urlExtension = extractAudioExtensionFromUrl(url)
  const taskExt = task.filePath.substring(task.filePath.lastIndexOf('.') + 1).toLowerCase()
  const taskBaseName = task.filePath
    .substring(task.filePath.lastIndexOf('/') + 1)
    .replace(/\.[^.]+$/, '')

  let downloadFilePath = task.filePath
  if (isBilibiliSource && urlExtension) {
    downloadFilePath = await getUniqueDownloadFilePath(
      downloadDir, `${taskBaseName}.download`, urlExtension
    )
    console.log(`DOWNLOAD event=temp_path_download source=bilibili path=${downloadFilePath}`)
  } else if (urlExtension && urlExtension !== taskExt) {
    downloadFilePath = await getUniqueDownloadFilePath(
      downloadDir, `${taskBaseName}.download`, urlExtension
    )
    finalFilePath = await getUniqueDownloadFilePath(downloadDir, taskBaseName, urlExtension)
    downloadActions.updateTask(task.id, { filePath: finalFilePath })
    console.log(
      `[DOWNLOAD][file] url_extension_mismatch url_ext=(${urlExtension}) task_ext=(${taskExt}) action=use_real_ext: ${downloadFilePath} -> ${finalFilePath}`
    )
  }

  if (target === 'local') await requestStoragePermission()

  // the per song "downloading" toast is gone: in a batch every one of them swallowed taps,
  // progress is visible on the download manager page instead
  let lastWritten = 0
  let lastTime = Date.now()
  let downloadTotal = 0
  let downloadedFilePath: string
  try {
    if (reuploadPaths.has(task.id)) {
      downloadedFilePath = reuploadPaths.get(task.id)!
      reuploadPaths.delete(task.id)
      finalFilePath = downloadedFilePath
      console.log('REUPLOAD event=reuse_local_file action=skip_download path=', downloadedFilePath)
    } else if (url.startsWith('file://') || url.startsWith('/')) {
      const sourcePath = url.startsWith('file://') ? url.slice('file://'.length) : url
      if (!(await RNFetchBlob.fs.exists(sourcePath))) {
        throw new Error(`本地音频文件不存在: ${sourcePath}`)
      }
      if (sourcePath === downloadFilePath) {
        downloadedFilePath = sourcePath
      } else {
        // The source is a file from the user's library. Work on a copy so the upload and the
        // cleanup below can never move or delete the original (it used to be renamed into the
        // cache directory and then unlinked).
        await RNFetchBlob.fs.cp(sourcePath, downloadFilePath).catch(async () => {
          await unlink(downloadFilePath).catch(() => {})
          await RNFetchBlob.fs.cp(sourcePath, downloadFilePath)
        })
        downloadedFilePath = downloadFilePath
        console.log(`DOWNLOAD event=copy_local_source ${sourcePath} -> ${downloadFilePath}`)
      }
    } else {
      const downloadTask = RNFetchBlob.config({
        path: downloadFilePath,
        fileCache: true,
      }).fetch('GET', url, headers)

      currentDownloadTask = downloadTask
      activeDownloadTasks.set(task.id, downloadTask)
      downloadTask.progress({ interval: 500 }, (written, total) => {
        const currentProgressTask = downloadState.tasks.find((t) => t.id === task.id)
        if (!currentProgressTask || currentProgressTask.status !== 'downloading') {
          console.log(
            `DOWN_QUEUE event=progress_ignored reason=task_paused_or_missing task_id=${task.id}`
          )
          return
        }

        const now = Date.now()
        const deltaTime = now - lastTime
        if (deltaTime === 0) return

        const deltaBytes = written - lastWritten
        const speed = deltaBytes / (deltaTime / 1000)

        lastWritten = written
        lastTime = now
        const percent = total > 0 ? written / total : 0
        if (total > 0) downloadTotal = total
        downloadActions.updateTask(task.id, {
          progress: {
            ...task.progress,
            percent,
            downloaded: written,
            total,
            speed: `${sizeFormate(speed)}/s`,
          },
        })
      })

      const res = await downloadTask
      downloadedFilePath = res.path()
      console.log('DOWNLOAD event=finished path=', downloadedFilePath)
    }

    if (finalFilePath !== downloadedFilePath) {
      try {
        await RNFetchBlob.fs.mv(downloadedFilePath, finalFilePath)
        downloadedFilePath = finalFilePath
        console.log(`DOWNLOAD event=rename_to_final path=${downloadedFilePath}`)
      } catch (renameError) {
        console.warn('DOWNLOAD event=rename_failed error=', renameError)
      }
    }
    downloadActions.updateTask(task.id, { localFilePath: downloadedFilePath })

    const qualitySizes = (task.musicInfo as any).meta?._qualitys
    if (qualitySizes && downloadTotal > 0) {
      const actualSizeMB = downloadTotal / (1024 * 1024)
      const matched =
        confirmQualityBySize(
          actualSizeMB,
          qualitySizes as Record<string, { size: string | null }>,
          (message) => console.log(`DOWNLOAD_QUALITY_VALIDATE ${message}`)
        ) ??
        findSuspectedQualityBySize(
          actualSizeMB,
          qualitySizes as Record<string, { size: string | null }>
        )
      if (matched && matched !== task.quality) {
        console.log(
          `DOWNLOAD_QUALITY_VALIDATE event=quality_matched requested=${task.quality} actual=${matched} action=update_task`
        )
        downloadActions.updateTask(task.id, { quality: matched as LX.Quality })
      }
    }

    const target = getTaskTarget(task)
    // A local file is uploaded untouched: rewriting tags or cover would change its bytes and
    // size, which is exactly what a playlist export must not do.
    if (!isBilibiliSource && target !== 'wycloud' && task.musicInfo.source !== 'local') {
      const metadataPath = await handleMetadata(task, downloadedFilePath)
      if (metadataPath !== downloadedFilePath) {
        downloadedFilePath = metadataPath
        downloadActions.updateTask(task.id, { localFilePath: downloadedFilePath })
      }
    } else {
      downloadActions.updateTask(task.id, {
        metadataStatus: { cover: 'success', lyric: 'success', tags: 'success' },
      })
    }

    if (getTaskTarget(task) === 'onedrive') {
      const config = await getOneDriveConfig()
      const downloadFolder = getOneDriveDownloadFolder(config)
      const uploadFileName = getTaskAudioFileName(task)
      const lyricPath =
        downloadedFilePath.substring(0, downloadedFilePath.lastIndexOf('.')) + '.lrc'
      try {
        const result = await uploadOneDriveFile({
          localPath: downloadedFilePath,
          fileName: uploadFileName,
          folder: downloadFolder,
          onProgress(uploaded, total) {
            const percent = total > 0 ? uploaded / total : 0
            downloadActions.updateTask(task.id, {
              progress: {
                ...task.progress,
                percent,
                downloaded: uploaded,
                total,
                speed: 'OneDrive',
              },
            })
          },
        })

        if (
          settingState.setting['download.writeLyric'] &&
          (await RNFetchBlob.fs.exists(lyricPath))
        ) {
          await uploadOneDriveFile({
            localPath: lyricPath,
            fileName: `${task.fileName}.lrc`,
            folder: downloadFolder,
          })
        }

        downloadActions.updateTask(task.id, {
          status: 'completed',
          remotePath: result.remotePath,
          remoteUrl: result.item.webUrl,
          progress: {
            ...task.progress,
            percent: 1,
            total: result.item.size ?? task.progress.total,
          },
        })
        await unlink(downloadedFilePath).catch(() => {})
        await unlink(lyricPath).catch(() => {})
        return
      } catch (uploadError: any) {
        downloadActions.updateTask(task.id, {
          status: 'error',
          error: uploadError?.message ?? String(uploadError),
        })
        return
      }
    } else if (getTaskTarget(task) === 'webdav') {
      const uploadFileName = getTaskAudioFileName(task)
      const lyricPath =
        downloadedFilePath.substring(0, downloadedFilePath.lastIndexOf('.')) + '.lrc'
      try {
        const result = await uploadWebDavFile({
          localPath: downloadedFilePath,
          fileName: uploadFileName,
          onProgress(uploaded, total) {
            const percent = total > 0 ? uploaded / total : 0
            downloadActions.updateTask(task.id, {
              progress: {
                ...task.progress,
                percent,
                downloaded: uploaded,
                total,
                speed: 'WebDAV',
              },
            })
          },
        })

        if (
          settingState.setting['download.writeLyric'] &&
          (await RNFetchBlob.fs.exists(lyricPath))
        ) {
          try {
            await uploadWebDavFile({
              localPath: lyricPath,
              fileName: `${task.fileName}.lrc`,
            })
          } catch (lyricError: any) {
            console.error(
              `[DOWNLOAD] lyric_upload_failed | id=${task.id} | ${lyricError?.message ?? lyricError}`
            )
          }
        }

        downloadActions.updateTask(task.id, {
          status: 'completed',
          remotePath: result.remotePath,
          remoteUrl: '',
          progress: {
            ...task.progress,
            percent: 1,
            total: task.progress.total,
          },
        })
        await unlink(downloadedFilePath).catch(() => {})
        await unlink(lyricPath).catch(() => {})
        return
      } catch (uploadError: any) {
        downloadActions.updateTask(task.id, {
          status: 'error',
          error: uploadError?.message ?? String(uploadError),
        })
        return
      }
    } else if (getTaskTarget(task) === 'wycloud') {
      const downloadedExtension = downloadedFilePath.slice(downloadedFilePath.lastIndexOf('.') + 1)
      const uploadFileName = `${task.fileName}.${downloadedExtension}`
      const lyricPath =
        downloadedFilePath.substring(0, downloadedFilePath.lastIndexOf('.')) + '.lrc'
      try {
        const uploadResult = await wySdk.extended.uploadCloudFile(
          downloadedFilePath,
          uploadFileName,
          {
            onProgress(uploaded: number, total: number) {
              const uploadTotal = total
              downloadActions.updateTask(task.id, {
                progress: {
                  ...task.progress,
                  percent: uploadTotal > 0 ? uploaded / uploadTotal : 0,
                  downloaded: uploaded,
                  total: uploadTotal,
                  speed: '网易云盘',
                },
              })
            },
            metadata: {
              name: task.musicInfo.name,
              singer: task.musicInfo.singer,
              albumName: task.musicInfo.meta.albumName,
            },
            matchSongId: task.musicInfo.source === 'wy' ? task.musicInfo.meta.songId : undefined,
          }
        )
        downloadActions.updateTask(task.id, {
          status: 'completed',
          remotePath: `网易云盘/${uploadFileName}`,
          remoteUrl: '',
          wyCloudResult: uploadResult.resultType,
          progress: {
            ...task.progress,
            percent: 1,
            downloaded: uploadResult.size,
            total: uploadResult.size,
            speed: '网易云盘',
          },
        })
        await unlink(downloadedFilePath).catch(() => {})
        await unlink(lyricPath).catch(() => {})
        return
      } catch (uploadError: unknown) {
        const message = uploadError instanceof Error ? uploadError.message : String(uploadError)
        downloadActions.updateTask(task.id, { status: 'error', errorMsg: message })
        return
      }
    }

    try {
      await RNFetchBlob.fs.scanFile([{ path: downloadedFilePath }])
      console.log(`[Download Manager] Media scan requested for: ${downloadedFilePath}`)
    } catch (scanError) {
      console.error(
        `[Download Manager] Failed to request media scan for ${downloadedFilePath}:`,
        scanError
      )
    }
    downloadActions.updateTask(task.id, {
      status: 'completed',
      progress: { ...task.progress, percent: 1 },
      filePath: downloadedFilePath,
    })

    // the per song "finished" toast is gone: notifyQueueDrained() fires one aggregate toast
  } finally {
    activeDownloadTasks.delete(task.id)
    currentDownloadTask = null
  }
}

const writeWavMetadata = async (task: DownloadTask, filePath: string, retry = false) => {
  const settings = settingState.setting
  const status = { ...task.metadataStatus }
  const shouldWrite = (field: keyof typeof status) => !retry || status[field] === 'fail'
  const tags = shouldWrite('tags') && settings['download.writeMetadata']
  const cover = shouldWrite('cover') && settings['download.writePicture']
  const embed = shouldWrite('lyric') && settings['download.writeEmbedLyric']
  const sidecar = shouldWrite('lyric') && settings['download.writeLyric']
  let tempCover = ''
  let readyCover = ''
  let embeddedLyric = ''

  try {
    if (cover) {
      try {
        const url = await getPicUrl({ musicInfo: task.musicInfo })
        const extension = getFileExtensionFromUrl(url) || 'jpg'
        tempCover = await getUniqueDownloadFilePath(
          RNFetchBlob.fs.dirs.CacheDir, `lx_temp_pic_${task.id}`, extension
        )
        await downloadCoverToFile(url, tempCover)
        readyCover = tempCover
      } catch (error) {
        status.cover = 'fail'
        console.error('[DOWNLOAD] wav_cover_prepare_failed', error)
      }
    }

    if (embed || sidecar) {
      try {
        const lyrics = await getLyricInfo({ musicInfo: task.musicInfo as LX.Music.MusicInfoOnline })
        const merged = mergeLyrics(
          lyrics.lyric,
          lyrics.tlyric,
          settings['download.writeRomaLyric'] ? lyrics.rlyric : null
        )
        if (embed) embeddedLyric = merged || ''
        if (sidecar && merged) await writeFile(`${filePath.slice(0, -4)}.lrc`, merged)
        status.lyric = 'success'
      } catch (error) {
        status.lyric = 'fail'
        console.error('[DOWNLOAD] wav_lyric_prepare_failed', error)
      }
    }

    if (tags || readyCover || embeddedLyric) {
      const metadata = tags
        ? {
            name: settings['download.writeAlias'] && task.musicInfo.alias
              ? `${task.musicInfo.name} (${task.musicInfo.alias})`
              : task.musicInfo.name,
            singer: task.musicInfo.singer,
            albumName: task.musicInfo.meta.albumName ?? '',
          }
        : {}
      try {
        // WAV tag writes share a single commit so they cannot overwrite each other.
        await writeAllMetadata(filePath, metadata, readyCover, embeddedLyric)
        if (tags) status.tags = 'success'
        if (readyCover) status.cover = 'success'
      } catch (error) {
        if (tags) status.tags = 'fail'
        if (readyCover) status.cover = 'fail'
        if (embeddedLyric) status.lyric = 'fail'
        console.error('[DOWNLOAD] wav_metadata_write_failed', error)
      }
    }
  } finally {
    if (tempCover) {
      try {
        await unlink(tempCover)
      } catch {}
    }
  }

  return status
}

const handleMetadata = async (task: DownloadTask, filePath: string) => {
  // 容器扩展名不对时先改名：jaudiotagger 按扩展名选解析器，改名前写入必然失败
  const fixedFilePath = await ensureAudioFileExtension(filePath)
  if (fixedFilePath !== filePath) {
    filePath = fixedFilePath
    downloadActions.updateTask(task.id, { filePath })
  }

  if (/\.wav$/i.test(filePath)) {
    downloadActions.updateTask(task.id, { metadataStatus: await writeWavMetadata(task, filePath) })
    return filePath
  }

  if (settingState.setting['download.writeMetadata']) {
    try {
      const title =
        settingState.setting['download.writeAlias'] && task.musicInfo.alias
          ? `${task.musicInfo.name} (${task.musicInfo.alias})`
          : task.musicInfo.name

      await writeMetadata(
        filePath,
        {
          name: title,
          singer: task.musicInfo.singer,
          albumName: task.musicInfo.meta.albumName,
        },
        true
      )
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, tags: 'success' },
      })
    } catch (e: any) {
      console.error('[DOWNLOAD] write_tags_failed', e?.message ?? e)
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, tags: 'fail' },
      })
    }
  }

  if (settingState.setting['download.writePicture']) {
    let coverTempPath: string | null = null
    try {
      const picUrl = await getPicUrl({ musicInfo: task.musicInfo })
      const extension = getFileExtensionFromUrl(picUrl) || 'jpg'
      coverTempPath = await getUniqueDownloadFilePath(
        RNFetchBlob.fs.dirs.CacheDir, `lx_temp_pic_${task.id}`, extension
      )
      console.log(`METADATA event=cover_download url=${picUrl} temp_path=${coverTempPath}`)
      await downloadCoverToFile(picUrl, coverTempPath)
      await writePic(filePath, coverTempPath)
      await unlink(coverTempPath)
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, cover: 'success' },
      })
    } catch (e: any) {
      console.error('[DOWNLOAD] write_cover_failed', e?.message ?? e)
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, cover: 'fail' },
      })
      if (coverTempPath) {
        try {
          await unlink(coverTempPath)
        } catch {
          /* ignore */
        }
      }
    }
  }

  if (
    settingState.setting['download.writeLyric'] ||
    settingState.setting['download.writeEmbedLyric']
  ) {
    try {
      const lyrics = await getLyricInfo({ musicInfo: task.musicInfo as LX.Music.MusicInfoOnline })
      const baseFilePath = filePath.substring(0, filePath.lastIndexOf('.'))
      const romaLyric = settingState.setting['download.writeRomaLyric'] ? lyrics.rlyric : null

      if (settingState.setting['download.writeEmbedLyric']) {
        const embedLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, romaLyric)
        if (embedLyricContent) {
          await writeLyric(filePath, embedLyricContent)
        }
      }
      if (settingState.setting['download.writeLyric']) {
        const finalLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, romaLyric)
        if (finalLyricContent) {
          const lrcPath = `${baseFilePath}.lrc`
          console.log(`METADATA event=lyric_file_write path=${lrcPath}`)
          await writeFile(lrcPath, finalLyricContent)
        }
      }
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, lyric: 'success' },
      })
    } catch (e: any) {
      console.error('[DOWNLOAD] write_lyric_failed', e?.message ?? e)
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, lyric: 'fail' },
      })
    }
  }
  return filePath
}

const finishMetadataRetry = (task: DownloadTask, metadataStatus: DownloadTask['metadataStatus']) => {
  downloadActions.updateTask(task.id, { metadataStatus })

  if (Object.values(metadataStatus).every((s) => s !== 'fail')) {
    toast('元信息已全部修复成功！')
  } else {
    toast('部分元信息修复失败，请检查日志', 'long')
  }
}

const retryMetadata = async (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task || task.isRemoteSynced || !task.filePath) {
    toast('任务或文件不存在，无法重试')
    return
  }

  toast('正在尝试重新获取元信息...')
  let filePath = task.filePath
  const metadataStatus = { ...task.metadataStatus }

  // 已经下到本地的旧任务（比如汽水被存成 .mp3 实际是 m4a）也能靠重试自愈
  const fixedFilePath = await ensureAudioFileExtension(filePath)
  if (fixedFilePath !== filePath) {
    filePath = fixedFilePath
    downloadActions.updateTask(task.id, { filePath })
  }

  if (/\.wav$/i.test(filePath)) {
    finishMetadataRetry(task, await writeWavMetadata(task, filePath, true))
    return
  }

  if (metadataStatus.tags === 'fail' && settingState.setting['download.writeMetadata']) {
    try {
      const title =
        settingState.setting['download.writeAlias'] && task.musicInfo.alias
          ? `${task.musicInfo.name} (${task.musicInfo.alias})`
          : task.musicInfo.name

      console.log(`RETRY_METADATA event=tag_write title=${title} singer=${task.musicInfo.singer}`)
      await writeMetadata(
        filePath,
        {
          name: title,
          singer: task.musicInfo.singer,
          albumName: task.musicInfo.meta.albumName,
        },
        true
      )
      metadataStatus.tags = 'success'
      console.log(`RETRY_METADATA event=tag_write_succeeded`)
    } catch (e: any) {
      console.error(
        `[Retry Metadata] Write Tags Error for ${task.musicInfo.name}:`,
        e?.message || e
      )
      metadataStatus.tags = 'fail'
    }
  }

  if (metadataStatus.cover === 'fail' && settingState.setting['download.writePicture']) {
    let coverTempPath: string | null = null
    try {
      const picUrl = await getPicUrl({ musicInfo: task.musicInfo as LX.Music.MusicInfoOnline })
      const extension = getFileExtensionFromUrl(picUrl) || 'jpg'
      coverTempPath = await getUniqueDownloadFilePath(
        RNFetchBlob.fs.dirs.CacheDir, `lx_temp_pic_${task.id}`, extension
      )

      console.log(`RETRY_METADATA event=cover_download url=${picUrl} temp_path=${coverTempPath}`)
      await downloadCoverToFile(picUrl, coverTempPath)
      await writePic(filePath, coverTempPath)
      await unlink(coverTempPath)
      metadataStatus.cover = 'success'
      console.log(`RETRY_METADATA event=cover_write_succeeded`)
    } catch (e: any) {
      console.error(
        `[Retry Metadata] Write Cover Error for ${task.musicInfo.name}:`,
        e?.message || e
      )
      metadataStatus.cover = 'fail'
      if (coverTempPath) {
        try {
          await unlink(coverTempPath)
        } catch {
          /* ignore */
        }
      }
    }
  }

  if (
    metadataStatus.lyric === 'fail' &&
    (settingState.setting['download.writeLyric'] ||
      settingState.setting['download.writeEmbedLyric'])
  ) {
    try {
      const lyrics = await getLyricInfo({ musicInfo: task.musicInfo as LX.Music.MusicInfoOnline })
      const baseFilePath = filePath.substring(0, filePath.lastIndexOf('.'))
      const romaLyric = settingState.setting['download.writeRomaLyric'] ? lyrics.rlyric : null

      if (settingState.setting['download.writeEmbedLyric']) {
        const embedLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, romaLyric)
        if (embedLyricContent) {
          await writeLyric(filePath, embedLyricContent)
        }
      }
      if (settingState.setting['download.writeLyric']) {
        const finalLyricContent = mergeLyrics(lyrics.lyric, lyrics.tlyric, romaLyric)
        if (finalLyricContent) {
          const lrcPath = `${baseFilePath}.lrc`
          console.log(`RETRY_METADATA event=lyric_file_write path=${lrcPath}`)
          await writeFile(lrcPath, finalLyricContent)
        }
      }
      metadataStatus.lyric = 'success'
      console.log(`RETRY_METADATA event=lyric_write_succeeded`)
    } catch (e: any) {
      console.error(
        `[Retry Metadata] Write Lyric Error for ${task.musicInfo.name}:`,
        e?.message || e
      )
      metadataStatus.lyric = 'fail'
    }
  }

  finishMetadataRetry(task, metadataStatus)
}

export const retryTask = (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task) return

  if (task.isRemoteSynced) {
    if (task.musicInfo.source === 'local') {
      toast('请从本地曲库重新选择歌曲下载')
      return
    }
    void addTask(task.musicInfo, task.quality, task.isForceCookie, getTaskTarget(task), 'ask', task)
    return
  }

  if (task.status === 'error' || !task.filePath) {
    toast('正在重新下载...')
    removeTask(task.id)
    setTimeout(() => {
      addTask(task.musicInfo, task.quality, task.isForceCookie, getTaskTarget(task))
    }, 200)
  } else if (Object.values(task.metadataStatus ?? {}).includes('fail')) {
    void retryMetadata(task.id)
  }
}

export const retryUploadTask = (taskId: string) => {
  const task = downloadState.tasks.find((item) => item.id === taskId)
  if (!task) return
  if (task.isRemoteSynced || task.target === 'wycloud') {
    retryTask(taskId)
    return
  }
  if (task.status !== 'error' || task.target === 'local' || !task.localFilePath) {
    return retryTask(taskId)
  }
  const t = task
  const localPath = t.localFilePath
  void RNFetchBlob.fs
    .exists(localPath)
    .then((exists) => {
      if (!exists) {
        retryTask(t.id)
        return
      }
      toast('正在重新上传已下载的文件...')
      downloadActions.updateTask(t.id, { status: 'downloading', errorMsg: undefined })
      reuploadPaths.set(t.id, localPath)
      void startDownload(t).catch((err) => {
        console.error(
          'REUPLOAD event=reupload_failed error=',
          err instanceof Error ? err.message : err
        )
        downloadActions.updateTask(t.id, { status: 'error', errorMsg: err?.message || String(err) })
      })
    })
    .catch(() => {
      retryTask(t.id)
    })
}

export const pauseAllTasks = () => {
  const pausableTasks = downloadState.tasks.filter(
    (t) => !t.isRemoteSynced && (t.status === 'downloading' || t.status === 'waiting')
  )
  if (pausableTasks.length === 0) {
    toast('没有正在下载的任务')
    return
  }
  for (const task of pausableTasks) {
    if (task.status === 'downloading') {
      const activeTask = activeDownloadTasks.get(task.id)
      if (activeTask) {
        activeTask.cancel((err: any) => {
          console.log(
            `DOWN_QUEUE event=pause_all_cancel task_id=${task.id} error=${err?.message || err}`
          )
        })
      }
    } else if (task.status === 'waiting') {
      const index = taskQueue.findIndex((t) => t.id === task.id)
      if (index > -1) taskQueue.splice(index, 1)
    }
  }
  downloadActions.updateTasksStatus(
    pausableTasks.map((t) => t.id),
    { status: 'paused', errorMsg: '' }
  )
  toast(`已暂停 ${pausableTasks.length} 个下载任务`)
}

export const clearPendingTasks = async () => {
  const pendingTasks = downloadState.tasks.filter(
    (t) => t.status === 'waiting' || t.status === 'paused' || t.status === 'error'
  )
  if (pendingTasks.length === 0) {
    toast('没有可清空的下载任务')
    return
  }
  const pendingIds = pendingTasks.map((t) => t.id)
  for (let i = taskQueue.length - 1; i >= 0; i--) {
    if (pendingIds.includes(taskQueue[i].id)) {
      taskQueue.splice(i, 1)
    }
  }
  for (const task of pendingTasks) {
    if (task.isRemoteSynced || !task.filePath) continue
    const activeTask = activeDownloadTasks.get(task.id)
    if (activeTask) {
      await new Promise<void>((resolve) => {
        activeTask.cancel(() => {
          if (activeDownloadTasks.get(task.id) === activeTask) activeDownloadTasks.delete(task.id)
          if (currentDownloadTask === activeTask) currentDownloadTask = null
          resolve()
        })
      })
    }
    try {
      await unlink(task.filePath)
    } catch (error) {
      console.error(
        `[Download Manager] Failed to delete pending file: ${
          error instanceof Error ? error.message : error
        }`
      )
    }
  }
  downloadActions.removeTasks(pendingIds)
  toast(`已清空 ${pendingTasks.length} 个下载任务`)
}

export const resumeTask = async (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task || task.isRemoteSynced || task.status !== 'paused') return

  if (taskQueue.some((t) => t.id === task.id)) {
    return
  }

  try {
    await unlink(task.filePath)
  } catch (error) {
    // Ignore cleanup failures so we can still restart the download.
  }

  downloadActions.updateTask(task.id, {
    status: 'waiting',
    errorMsg: '',
    progress: { percent: 0, speed: '', downloaded: 0, total: 0 },
    metadataStatus: { cover: 'pending', lyric: 'pending', tags: 'pending' },
  })
  taskQueue.push(task)
  batchTaskIds.push(task.id)
  processQueue()
}

export const resumeAllTasks = () => {
  const resumableTasks = downloadState.tasks.filter(
    (t) => !t.isRemoteSynced && (t.status === 'paused' || t.status === 'error')
  )
  if (resumableTasks.length === 0) {
    toast('没有可恢复的任务')
    return
  }
  let resumedCount = 0
  for (const task of resumableTasks) {
    if (task.status === 'error') {
      retryTask(task.id)
    } else {
      void resumeTask(task.id)
    }
    resumedCount++
  }
  toast(`已恢复 ${resumedCount} 个下载任务`)
}

export const addTask = async (
  musicInfo: LX.Music.MusicInfo,
  quality: LX.Quality,
  isForceCookie: boolean = false,
  target: DownloadTarget = 'local',
  duplicateMode: DuplicateDownloadMode = 'ask',
  retryImportedTask?: DownloadTask
) => {
  let extension = getFileExtension(quality, musicInfo.source)
  if (musicInfo.source === 'bilibili') extension = 'mp3'
  if (musicInfo.source === 'local') {
    const localExtension = await getLocalSourceExtension(musicInfo)
    if (localExtension) extension = localExtension
  }

  let finalSingerString = musicInfo.singer
  if (musicInfo.artists && musicInfo.artists.length > 6) {
    finalSingerString =
      musicInfo.artists
        .slice(0, 6)
        .map((artist) => artist.name)
        .join('、') + '...'
  }
  const fileName = filterFileName(
    settingState.setting['download.fileName']
      .replace('歌名', musicInfo.name)
      .replace('歌手', finalSingerString)
  )
  const id = toMD5(`${musicInfo.id}-${quality}-${target}`)
  const downloadDir =
    target !== 'local'
      ? RNFetchBlob.fs.dirs.CacheDir
      : settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'

  const existingTask = downloadState.tasks.find((task) => task.id === id)
  if (existingTask) {
    if (
      (!existingTask.isRemoteSynced &&
        (existingTask.status === 'waiting' || existingTask.status === 'downloading')) ||
      taskQueue.some((task) => task.id === id) ||
      activeDownloadTasks.has(id)
    ) {
      toast(`“${musicInfo.name}”正在下载或等待下载`)
      return
    }
    if (duplicateMode === 'ask' &&
        !(existingTask === retryImportedTask && existingTask.isRemoteSynced)) {
      const overwrite = await confirmDialog({
        title: '重复下载',
        message: `“${musicInfo.name}”的${quality.toUpperCase()}下载记录已存在，是否重新下载并覆盖？`,
        cancelButtonText: '否',
        confirmButtonText: '是',
      })
      if (overwrite !== true) return
    }
    await removeTaskInternal(existingTask.id)
  }

  const existingLocalTask = existingTask && !existingTask.isRemoteSynced ? existingTask : undefined

  // different qualities can share one extension (lossless and master are both flac), so an
  // existing file must not be overwritten: append _1 / _2 to keep every quality
  // 扩展名变了的旧任务（汽水早期把 m4a 存成 .mp3）也不能复用旧路径，否则新文件还是写进旧容器名
  const existingExt = existingLocalTask
    ? existingLocalTask.filePath.substring(existingLocalTask.filePath.lastIndexOf('.') + 1).toLowerCase()
    : ''
  const filePath =
    target !== 'local'
      ? await getUniqueDownloadFilePath(downloadDir, `lx_upload_${id}`, extension)
      : existingLocalTask && existingExt === extension
        ? existingLocalTask.filePath
        : await getUniqueDownloadFilePath(downloadDir, fileName, extension)

  if (existingLocalTask && existingExt && existingExt !== extension) {
    // 重新下载并覆盖时清掉按旧格式命名的文件，避免同名两首
    await unlink(existingLocalTask.filePath).catch(() => {})
  }

  const task: DownloadTask = {
    id,
    musicInfo,
    quality,
    status: 'waiting',
    filePath,
    fileName,
    progress: { percent: 0, speed: '', downloaded: 0, total: 0 },
    metadataStatus: { cover: 'pending', lyric: 'pending', tags: 'pending' },
    createdAt: Date.now(),
    isForceCookie,
    target,
  }

  if (retryImportedTask?.isRemoteSynced && retryImportedTask.id !== id &&
      downloadState.tasks.includes(retryImportedTask)) {
    downloadActions.removeTask(retryImportedTask.id)
  }
  downloadActions.addTask(task)
  taskQueue.push(task)
  // counted into this round; the drain notice uses the success / failure counts
  batchTaskIds.push(task.id)
  processQueue()
}

const removeTaskInternal = async (id: string) => {
  const taskToRemove = downloadState.tasks.find((t) => t.id === id)
  const activeTask = activeDownloadTasks.get(id)
  if (activeTask && taskToRemove && !taskToRemove.isRemoteSynced &&
      taskToRemove.status === 'downloading') {
    await new Promise<void>((resolve) => {
      activeTask.cancel(async () => {
        try {
          if (taskToRemove.filePath) await unlink(taskToRemove.filePath)
        } catch (error) {
          console.error(
            `[Download Manager] Failed to delete partial file on remove:`,
            error instanceof Error ? error.message : error
          )
        } finally {
          if (activeDownloadTasks.get(id) === activeTask) activeDownloadTasks.delete(id)
          if (currentDownloadTask === activeTask) currentDownloadTask = null
          resolve()
        }
      })
    })
  } else if (taskToRemove && !taskToRemove.isRemoteSynced &&
      taskToRemove.status !== 'completed' && taskToRemove.filePath) {
    await unlink(taskToRemove.filePath).catch(() => {})
  }
  const taskIndex = taskQueue.findIndex((t) => t.id === id)
  if (taskIndex > -1) taskQueue.splice(taskIndex, 1)
  downloadActions.removeTask(id)
  processQueue()
}

export const removeTask = (id: string) => {
  void removeTaskInternal(id)
}

/**
 * Batch download tasks - add download tasks with interval
 * @param musicInfos Selected song list
 */
export const batchDownload = async (
  musicInfos: LX.Music.MusicInfo[],
  target: DownloadTarget = 'local'
) => {
  console.log(
    `[DOWNLOAD][batch] start | input_count=${musicInfos.length} | list_id_sample=${musicInfos
      .slice(0, 5)
      .map((m) => m.id)
      .join(',')}${musicInfos.length > 5 ? '...' : ''}`
  )
  const cookie = settingState.setting['common.wy_cookie']
  const hasWyMusic = musicInfos.some((m) => m.source === 'wy')

  if (hasWyMusic && !cookie) {
  }

  let otherCount = 0
  for (const musicInfo of musicInfos) {
    if (musicInfo.source !== 'wy') otherCount++
  }

  const tips: string[] = []
  if (otherCount > 0) tips.push(`${otherCount}首其他音源`)
  toast(
    `准备添加 ${musicInfos.length} 首歌曲到下载队列${tips.length ? ` (${tips.join(', ')})` : ''}`
  )

  const downloadItems = musicInfos.map((musicInfo) => ({
    musicInfo,
    quality: getPreferredQuality(musicInfo.source, 'download'),
  }))
  const duplicateCount = downloadItems.filter(({ musicInfo, quality }) => {
    const id = toMD5(`${musicInfo.id}-${quality}-${target}`)
    return downloadState.tasks.some((task) => task.id === id)
  }).length
  let duplicateMode: DuplicateDownloadMode = 'ask'
  if (duplicateCount > 5) {
    const overwriteAll = await confirmDialog({
      title: '发现大量重复下载',
      message: `当前选择中有 ${duplicateCount} 首歌曲存在相同音质的下载记录，是否全部重新下载并覆盖？选择“否”后将逐首询问。`,
      cancelButtonText: '否，逐首选择',
      confirmButtonText: '是，全部覆盖',
    })
    if (overwriteAll === true) duplicateMode = 'overwrite'
  }

  for (const [index, { musicInfo, quality }] of downloadItems.entries()) {
    const isForceCookie = false
    console.log(
      `[DOWNLOAD][batch] add item=${index + 1}/${downloadItems.length} | id=${musicInfo.id} | name=${musicInfo.name} | source=${musicInfo.source} | quality=${quality} | force_cookie=${isForceCookie}`
    )
    await addTask(musicInfo, quality, isForceCookie, target, duplicateMode)
  }
  console.log(
    `[DOWNLOAD][batch] add_done | total=${musicInfos.length} | queue_len=${taskQueue.length}`
  )
}
