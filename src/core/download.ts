import RNFetchBlob from 'rn-fetch-blob'
import { Buffer } from 'buffer'
import { toMD5, toast, requestStoragePermission, confirmDialog } from '@/utils/tools'
import { getMusicUrl, getLyricInfo } from '@/core/music'
import { confirmQualityBySize, findSuspectedQualityBySize } from '@/core/music/urlValidator'
import {
  getFileExtension,
  getFileExtensionFromUrl,
} from '@/screens/Home/Views/Mylist/MusicList/download/utils'
import { mergeLyrics } from '@/screens/Home/Views/Mylist/MusicList/download/lrcTool'
import { writeFile, unlink } from '@/utils/fs'
import { writeMetadata, writePic, writeLyric } from '@/utils/localMediaMetadata'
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

// 类型补全：原先裸用 DownloadTask（声明缺失，仅类型位置、无运行时影响）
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

// 封面图片大小上限（字节）：超过即视为异常，跳过封面写入，避免整读超大响应体 OOM
const COVER_MAX_BYTES = 8 * 1024 * 1024

// 用 RN 内置 fetch 下载封面到本地文件，避免使用 RNFetchBlob 的全局 OkHttp 连接池。
// 原因：RNFetchBlob 在请求失败时底层 response 未关闭，会污染其全局单例连接池，
// 导致之后任意一个 RNFetchBlob 请求复用脏连接时同步抛出
// "previous response is still open" 原生异常——debug 包会因此崩溃，release 包静默吞掉。
// RN 内置 fetch 走 ReactAndroid 独立的 OkHttpClient，response 管理正常，与 RNFetchBlob 池完全隔离。
// ⚠️ OOM 防护：RN 内置 fetch 会把整个响应体一次性读入内存（NetworkingModule -> BlobModule），
// 若音源返回的封面 URL 实际指向大文件（如音频），会直接 OutOfMemoryError 崩溃。
// 因此先 HEAD 预检：Content-Type 必须是 image/* 且 Content-Length 在安全上限内，否则跳过封面。
const downloadCoverToFile = async (picUrl: string, picPath: string): Promise<void> => {
  // 预检：确认是图片且大小在安全范围内，避免 RN fetch 整读超大响应体导致 OOM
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
  return `${task.fileName}.${getFileExtension(task.quality)}`
}

const runDownloadTask = async (task: DownloadTask) => {
  console.log(
    `[DownQueue] 启动任务 | id=${task.id} | 歌名=${task.musicInfo.name} | 音源=${task.musicInfo.source} | 音质=${task.quality} | active=${activeDownloadCount} | 剩余队列=${taskQueue.length}`
  )
  try {
    await startDownload(task)
  } catch (error: any) {
    console.error(`DOWN_QUEUE event=download_exception task_id=${task.id} error=${error?.message || error}`)
    const currentTask = downloadState.tasks.find((t) => t.id === task.id)
    if (currentTask && currentTask.status === 'paused') {
      console.log(`DOWN_QUEUE event=download_error_ignored reason=task_paused task_id=${task.id}`)
    } else {
      downloadActions.updateTask(task.id, { status: 'error', errorMsg: error.message })
    }
  } finally {
    activeDownloadCount--
    console.log(
      `[DownQueue] 任务结束 | id=${task.id} | active=${activeDownloadCount} | 剩余队列=${taskQueue.length}`
    )
    processQueue()
  }
}

// 并发调度：在不超过最大并发数的前提下，尽可能从队列启动任务。
// 单任务串行时代由 isProcessing 标志控制，现在改为活动任务计数池。
const processQueue = () => {
  const max = getMaxConcurrentDownloads()
  console.log(
    `[DownQueue] processQueue 触发 | active=${activeDownloadCount} | 队列长度=${taskQueue.length} | 最大并发=${max}`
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
    `[DownQueue] startDownload 进入 | id=${task.id} | 歌名=${task.musicInfo.name} | 音源=${task.musicInfo.source} | isForceCookie=${task.isForceCookie}`
  )

  // 如果用户已经暂停了该任务（例如在等待队列中刚被取出、或 reupload 任务被暂停），直接退出
  const initialTask = downloadState.tasks.find((t) => t.id === task.id)
  if (!initialTask || initialTask.status === 'paused') {
    console.log(`DOWN_QUEUE event=start_skipped reason=task_paused task_id=${task.id}`)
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
    // [已注释] 网易 Cookie 直连下载分支：CK 全部为 bug、完全不可用，整体禁用。
    // 原逻辑：task.isForceCookie 时绕过自定义API、直接走 wySdk.cookie.getMusicUrl（用户填的网易 CK），
    // 非会员 CK 在批量/单点下载 VIP 歌曲时会被 api-cookie.js 拒绝而报错。
    // 现统一走下方「自定义API」逻辑（与播放一致，优先自定义API）。
    // if (task.isForceCookie && task.musicInfo.source === 'wy') {
    //   const highQualityLevels: LX.Quality[] = ['flac', 'hires', 'master', 'atmos', 'atmos_plus'];
    //   console.log(`[Batch Download] Forcing cookie for ${task.musicInfo.name}`);
    //   try {
    //     const result = await wySdk.cookie.getMusicUrl(task.musicInfo, task.quality).promise;
    //     if (!result.url) throw new Error('Cookie 未能获取到URL');
    //     if (result.level === 'exhigh' && highQualityLevels.includes(task.quality)) {
    //       throw new Error(`请求的音质 ${task.quality} 不可用`);
    //     }
    //     url = result.url;
    //   } catch (error: any) {
    //     toast(`${task.musicInfo.name} 下载失败: ${error.message}`, 'short');
    //     removeTask(task.id);
    //     return;
    //   }
    // } else {
    if (task.musicInfo.source === 'bilibili') {
      console.log(`DOWNLOAD event=source_handling source=bilibili`)
      try {
        const result = await bilibiliSdk.getMusicUrl(task.musicInfo, task.quality).promise
        url = result.url
        if (result.headers) {
          headers = result.headers
          console.log(`DOWNLOAD event=use_custom_headers source=bilibili`)
        }
      } catch (error: any) {
        toast(`${task.musicInfo.name} 下载失败: ${error.message}`, 'short')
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
    `[DownQueue] startDownload 取得URL | id=${task.id} | url是否有效=${!!url} | url=${url ? url : '(空)'}`
  )

  // 获取 URL 阶段可能被用户暂停；如果状态已变，则不再继续下载
  const currentTask = downloadState.tasks.find((t) => t.id === task.id)
  if (!currentTask || currentTask.status === 'paused') {
    console.log(`DOWN_QUEUE event=aborted stage=fetch_url reason=task_paused task_id=${task.id}`)
    return
  }

  const urlExtension = getFileExtensionFromUrl(url)
  const taskExt = task.filePath.substring(task.filePath.lastIndexOf('.') + 1).toLowerCase()

  let downloadFilePath = task.filePath
  if (isBilibiliSource && urlExtension) {
    downloadFilePath = `${downloadDir}/${task.fileName}.download.${urlExtension}`
    console.log(`DOWNLOAD event=temp_path_download source=bilibili path=${downloadFilePath}`)
  } else if (urlExtension && urlExtension !== taskExt) {
    downloadFilePath = `${downloadDir}/${task.fileName}.download.${urlExtension}`
    finalFilePath = `${downloadDir}/${task.fileName}.${urlExtension}`
    console.log(
      `[Download] URL 扩展名(${urlExtension})与任务扩展名(${taskExt})不一致，使用真实扩展名下载: ${downloadFilePath} -> ${finalFilePath}`
    )
  }

  if (target === 'local') await requestStoragePermission()

  if (!task.isForceCookie) {
    toast(`${task.fileName} 正在下载...`, 'short')
  }
  let lastWritten = 0
  let lastTime = Date.now()
  let downloadTotal = 0
  let downloadedFilePath: string
  try {
    if (reuploadPaths.has(task.id)) {
      // 重新上传：跳过下载，直接复用已下载好的本地文件
      downloadedFilePath = reuploadPaths.get(task.id)!
      reuploadPaths.delete(task.id)
      finalFilePath = downloadedFilePath // 避免后续重命名把缓存文件移走
      console.log('REUPLOAD event=reuse_local_file action=skip_download path=', downloadedFilePath)
    } else if (url.startsWith('file://') || url.startsWith('/')) {
      // 汽水 SDK 已完成下载/解密，返回的是本地文件 URI，不能再交给 RNFetchBlob 发起 HTTP 请求。
      downloadedFilePath = url.startsWith('file://') ? url.slice('file://'.length) : url
      if (!(await RNFetchBlob.fs.exists(downloadedFilePath))) {
        throw new Error(`本地音频文件不存在: ${downloadedFilePath}`)
      }
      console.log('DOWNLOAD event=use_source_prepared_file path=', downloadedFilePath)
    } else {
      const downloadTask = RNFetchBlob.config({
        path: downloadFilePath,
        fileCache: true,
      }).fetch('GET', url, headers)

      currentDownloadTask = downloadTask
      activeDownloadTasks.set(task.id, downloadTask)
      downloadTask.progress({ interval: 500 }, (written, total) => {
        // 用户暂停后，忽略仍可能残留的进度回调，避免进度条在暂停后还继续跑
        const currentProgressTask = downloadState.tasks.find((t) => t.id === task.id)
        if (!currentProgressTask || currentProgressTask.status !== 'downloading') {
          console.log(`DOWN_QUEUE event=progress_ignored reason=task_paused_or_missing task_id=${task.id}`)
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

    // 只在完整下载大小唯一命中元数据档位时，才确认真实音质。
    // 精确匹配优先；无精确命中时用疑似兜底（0.5~2x 内最接近档位），
    // 与播放/音源测试「疑似=等于」逻辑一致，避免下载低质文件却标注高音质。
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
        console.log(`DOWNLOAD_QUALITY_VALIDATE event=quality_matched requested=${task.quality} actual=${matched} action=update_task`)
        downloadActions.updateTask(task.id, { quality: matched as LX.Quality })
      }
    }

    const target = getTaskTarget(task)
    if (!isBilibiliSource && target !== 'wycloud') {
      await handleMetadata(task, downloadedFilePath)
    } else if (isBilibiliSource) {
      console.log('DOWNLOAD event=metadata_skipped source=bilibili')
      downloadActions.updateTask(task.id, {
        metadataStatus: { cover: 'success', lyric: 'success', tags: 'success' },
      })
    } else {
      console.log('DOWNLOAD event=metadata_skipped reason=wy_cloud_keep_original')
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
        toast(`${uploadFileName} 正在上传到 OneDrive...`, 'short')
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
        toast(`${uploadFileName} 已上传到 OneDrive!`, 'short')
        return
      } catch (uploadError: any) {
        console.error('DOWNLOAD event=upload_failed target=onedrive error=', uploadError)
        downloadActions.updateTask(task.id, {
          status: 'error',
          error: uploadError?.message ?? String(uploadError),
        })
        toast(`OneDrive 上传失败: ${uploadError?.message ?? String(uploadError)}`, 'long')
        // 上传失败不删本地缓存，保留文件以便「重新上传」
        return
      }
    } else if (getTaskTarget(task) === 'webdav') {
      const uploadFileName = getTaskAudioFileName(task)
      const lyricPath =
        downloadedFilePath.substring(0, downloadedFilePath.lastIndexOf('.')) + '.lrc'
      try {
        toast(`${uploadFileName} 正在上传到 WebDAV...`, 'short')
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
            // 音频已上传成功，歌词失败不应回滚整个任务，否则会在服务器上留下孤儿音频
            toast(
              `歌词上传失败（音频已上传）: ${lyricError.message ?? String(lyricError)}`,
              'short'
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
        toast(`${uploadFileName} 已上传到 WebDAV!`, 'short')
        return
      } catch (uploadError: any) {
        console.error('DOWNLOAD event=upload_failed target=webdav error=', uploadError)
        downloadActions.updateTask(task.id, {
          status: 'error',
          error: uploadError?.message ?? String(uploadError),
        })
        toast(`WebDAV 上传失败: ${uploadError?.message ?? String(uploadError)}`, 'long')
        // 上传失败不删本地缓存，保留文件以便「重新上传」
        return
      }
    } else if (getTaskTarget(task) === 'wycloud') {
      const downloadedExtension = downloadedFilePath.slice(downloadedFilePath.lastIndexOf('.') + 1)
      const uploadFileName = `${task.fileName}.${downloadedExtension}`
      const lyricPath =
        downloadedFilePath.substring(0, downloadedFilePath.lastIndexOf('.')) + '.lrc'
      try {
        toast(`${uploadFileName} 正在处理到网易云盘...`, 'short')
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
        const successMessage = {
          uploaded: `${uploadFileName} 已上传到网易云盘`,
          imported: `${uploadFileName} 已导入网易云盘`,
        }[uploadResult.resultType]
        toast(successMessage, 'short')
        return
      } catch (uploadError: unknown) {
        const message = uploadError instanceof Error ? uploadError.message : String(uploadError)
        console.error('DOWNLOAD event=upload_failed target=wy_cloud error=', uploadError)
        downloadActions.updateTask(task.id, { status: 'error', errorMsg: message })
        toast(`网易云盘上传失败: ${message}`, 'long')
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

    if (!task.isForceCookie) {
      toast(`${task.fileName} 下载完成!`, 'short')
    }
  } finally {
    activeDownloadTasks.delete(task.id)
    currentDownloadTask = null
  }
}

const handleMetadata = async (task: DownloadTask, filePath: string) => {
  console.log('METADATA event=processing_started path=', filePath)

  const fileExt = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase()
  console.log(`METADATA event=file_format ext=${fileExt}`)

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
      console.error('METADATA event=tag_write_failed error=', e?.message || e)
      toast('标签信息写入失败', 'short')
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, tags: 'fail' },
      })
    }
  }

  const downloadDir =
    settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'
  if (settingState.setting['download.writePicture']) {
    let coverTempPath: string | null = null
    try {
      const picUrl = await getPicUrl({ musicInfo: task.musicInfo })
      const extension = getFileExtensionFromUrl(picUrl) || 'jpg'
      coverTempPath = `${downloadDir}/temp.${extension}`
      console.log(`METADATA event=cover_download url=${picUrl} temp_path=${coverTempPath}`)
      await downloadCoverToFile(picUrl, coverTempPath)
      console.log(`METADATA event=cover_downloaded action=write_to_audio`)
      await writePic(filePath, coverTempPath)
      await unlink(coverTempPath)
      console.log(`METADATA event=cover_written`)
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, cover: 'success' },
      })
    } catch (e: any) {
      console.error('METADATA event=cover_write_failed error=', e?.message || e)
      toast('封面写入失败', 'short')
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, cover: 'fail' },
      })
      // 失败时清理可能残留的临时封面文件，避免污染下载目录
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
          console.log(`METADATA event=embedded_lyric_write`)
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
      console.error('METADATA event=lyric_write_failed error=', e?.message || e)
      toast('歌词写入失败', 'short')
      downloadActions.updateTask(task.id, {
        metadataStatus: { ...task.metadataStatus, lyric: 'fail' },
      })
    }
  }
}

export const retryMetadata = async (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task || !task.filePath) {
    toast('任务或文件不存在，无法重试')
    return
  }

  console.log(`RETRY_METADATA event=retry_started path=${task.filePath}`)
  toast('正在尝试重新获取元信息...')
  const filePath = task.filePath
  const metadataStatus = { ...task.metadataStatus }

  const fileExt = filePath.substring(filePath.lastIndexOf('.') + 1).toLowerCase()
  console.log(`RETRY_METADATA event=file_format ext=${fileExt}`)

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
      coverTempPath = `${RNFetchBlob.fs.dirs.CacheDir}/lx_temp_pic_${task.id}.${extension}`

      console.log(`RETRY_METADATA event=cover_download url=${picUrl} temp_path=${coverTempPath}`)
      await downloadCoverToFile(picUrl, coverTempPath)
      console.log(`RETRY_METADATA event=cover_downloaded action=write`)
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
          console.log(`RETRY_METADATA event=embedded_lyric_write`)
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

  downloadActions.updateTask(task.id, { metadataStatus })

  if (Object.values(metadataStatus).every((s) => s !== 'fail')) {
    toast('元信息已全部修复成功！')
  } else {
    toast('部分元信息修复失败，请检查日志', 'long')
  }
}

export const retryTask = (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task) return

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
  if (task.target === 'wycloud') {
    console.log('REUPLOAD event=redownload_original reason=avoid_stale_rewritten_cache')
    retryTask(taskId)
    return
  }
  // 仅对「远程目标 + 上传失败 + 本地已有下载文件」走重新上传；其余退回普通重新下载
  if (task.status !== 'error' || task.target === 'local' || !task.localFilePath) {
    return retryTask(taskId)
  }
  const t = task
  const localPath = t.localFilePath
  void RNFetchBlob.fs
    .exists(localPath)
    .then((exists) => {
      if (!exists) {
        console.warn(`REUPLOAD event=local_file_missing action=redownload path=${localPath}`)
        retryTask(t.id)
        return
      }
      console.log(`REUPLOAD event=reupload_started path=${localPath}`)
      toast('正在重新上传已下载的文件...')
      downloadActions.updateTask(t.id, { status: 'downloading', errorMsg: undefined })
      reuploadPaths.set(t.id, localPath)
      void startDownload(t).catch((err) => {
        console.error('REUPLOAD event=reupload_failed error=', err instanceof Error ? err.message : err)
        downloadActions.updateTask(t.id, { status: 'error', errorMsg: err?.message || String(err) })
      })
    })
    .catch(() => {
      retryTask(t.id)
    })
}

export const pauseTask = (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task) return

  if (task.status === 'downloading') {
    const activeTask = activeDownloadTasks.get(taskId)
    if (activeTask) {
      activeTask.cancel((err: any) => {
        console.log(`DOWN_QUEUE event=manual_pause_cancel task_id=${taskId} error=${err?.message || err}`)
      })
    }
    downloadActions.updateTask(taskId, { status: 'paused', errorMsg: '' })
  } else if (task.status === 'waiting') {
    const idx = taskQueue.findIndex((t) => t.id === taskId)
    if (idx > -1) taskQueue.splice(idx, 1)
    downloadActions.updateTask(taskId, { status: 'paused', errorMsg: '' })
  }
}

export const pauseAllTasks = () => {
  const pausableTasks = downloadState.tasks.filter(
    (t) => t.status === 'downloading' || t.status === 'waiting'
  )
  if (pausableTasks.length === 0) {
    toast('没有正在下载的任务')
    return
  }
  // 先逐个取消正在进行的网络下载（异步 cancel，不影响下方状态批量更新）
  for (const task of pausableTasks) {
    if (task.status === 'downloading') {
      const activeTask = activeDownloadTasks.get(task.id)
      if (activeTask) {
        activeTask.cancel((err: any) => {
          console.log(`DOWN_QUEUE event=pause_all_cancel task_id=${task.id} error=${err?.message || err}`)
        })
      }
    } else if (task.status === 'waiting') {
      const idx = taskQueue.findIndex((t) => t.id === task.id)
      if (idx > -1) taskQueue.splice(idx, 1)
    }
  }
  // 一次性批量更新状态，仅触发 1 次列表刷新（避免逐个 updateTask 造成多次全量重渲染卡顿）
  downloadActions.updateTasksStatus(
    pausableTasks.map((t) => t.id),
    { status: 'paused', errorMsg: '' }
  )
  toast(`已暂停 ${pausableTasks.length} 个下载任务`)
}

// 一键清空所有「尚未下载完成」的任务：等待中(waiting) + 已中断/暂停(paused) + 可继续/失败(error)。
// 把其中仍是 waiting 的项从等待队列 taskQueue 移除，并从任务列表批量删除；
// 不影响正在下载(downloading)与已完成(completed)的任务。
export const clearPendingTasks = () => {
  const pendingTasks = downloadState.tasks.filter(
    (t) => t.status === 'waiting' || t.status === 'paused' || t.status === 'error'
  )
  if (pendingTasks.length === 0) {
    toast('没有可清空的下载任务')
    return
  }
  const pendingIds = pendingTasks.map((t) => t.id)
  // 从等待队列中移除其中仍是 waiting 的任务
  for (let i = taskQueue.length - 1; i >= 0; i--) {
    if (pendingIds.includes(taskQueue[i].id)) {
      taskQueue.splice(i, 1)
    }
  }
  // 从任务列表批量删除（单次刷新）
  downloadActions.removeTasks(pendingIds)
  toast(`已清空 ${pendingTasks.length} 个下载任务`)
}

export const resumeTask = async (taskId: string) => {
  const task = downloadState.tasks.find((t) => t.id === taskId)
  if (!task) return
  if (task.status !== 'paused') return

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
  processQueue()
}

// 一键恢复所有「已中断(paused)」与「失败(error)」的下载任务。
// paused 走 resumeTask 重新入队；error 走 retryTask 重新下载。
export const resumeAllTasks = () => {
  const resumableTasks = downloadState.tasks.filter(
    (t) => t.status === 'paused' || t.status === 'error'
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
  duplicateMode: DuplicateDownloadMode = 'ask'
) => {
  let extension = getFileExtension(quality)
  if (musicInfo.source === 'bilibili') extension = 'mp3'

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
  const filePath =
    target !== 'local'
      ? `${downloadDir}/lx_upload_${id}.${extension}`
      : `${downloadDir}/${fileName}.${extension}`

  const existingTask = downloadState.tasks.find((task) => task.id === id)
  if (existingTask) {
    if (
      existingTask.status === 'waiting' ||
      existingTask.status === 'downloading' ||
      taskQueue.some((task) => task.id === id) ||
      activeDownloadTasks.has(id)
    ) {
      toast(`“${musicInfo.name}”正在下载或等待下载`)
      return
    }
    if (duplicateMode === 'ask') {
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

  downloadActions.addTask(task)
  taskQueue.push(task)
  console.log(`DOWN_QUEUE event=task_enqueued queue_size=${taskQueue.length}`)
  processQueue()
}

const removeTaskInternal = async (id: string) => {
  console.log(`DOWN_QUEUE event=task_removed task_id=${id}`)
  const taskToRemove = downloadState.tasks.find((t) => t.id === id)
  const activeTask = activeDownloadTasks.get(id)
  if (activeTask && taskToRemove && taskToRemove.status === 'downloading') {
    await new Promise<void>((resolve) => {
      activeTask.cancel(async () => {
        try {
          if (taskToRemove.filePath) await unlink(taskToRemove.filePath)
        } catch (error) {
          console.error(`[Download Manager] Failed to delete partial file on remove:`, error instanceof Error ? error.message : error)
        } finally {
          if (activeDownloadTasks.get(id) === activeTask) activeDownloadTasks.delete(id)
          if (currentDownloadTask === activeTask) currentDownloadTask = null
          resolve()
        }
      })
    })
  } else if (taskToRemove && taskToRemove.status !== 'completed' && taskToRemove.filePath) {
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
    `[BatchDownload] 开始批量下载 | 传入歌曲数量=${musicInfos.length} | 列表id样本=${musicInfos
      .slice(0, 5)
      .map((m) => m.id)
      .join(',')}${musicInfos.length > 5 ? '...' : ''}`
  )
  const cookie = settingState.setting['common.wy_cookie']
  const hasWyMusic = musicInfos.some((m) => m.source === 'wy')

  if (hasWyMusic && !cookie) {
    // 网易云歌曲在未登录时继续使用可用的非 Cookie 下载链路。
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
      `[BatchDownload] 添加第 ${index + 1}/${downloadItems.length} 首 | id=${musicInfo.id} | 歌名=${musicInfo.name} | 音源=${musicInfo.source} | 音质=${quality} | isForceCookie=${isForceCookie}`
    )
    await addTask(musicInfo, quality, isForceCookie, target, duplicateMode)
  }
  console.log(
    `[BatchDownload] 批量添加完成 | 共 ${musicInfos.length} 首 | 当前队列长度=${taskQueue.length}`
  )
}
