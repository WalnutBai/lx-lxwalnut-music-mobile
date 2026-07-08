import {
  isInitialized,
  initial as playerInitial,
  isEmpty,
  setPause,
  setPlay,
  setResource,
  setStop, initTrackInfo,
} from '@/plugins/player'
import { setStatusText } from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import settingState from '@/store/setting/state'
import { getList, setPlayMusicInfo, setMusicInfo, setPlayListId } from '@/core/player/playInfo'
import { clearPlayedList, addPlayedList, removePlayedList } from '@/core/player/playedList'
import { clearTempPlayeList, removeTempPlayList } from '@/core/player/tempPlayList'
import { getMusicUrl, getPicPath, getLyricInfo } from '@/core/music'
import { getOtherSource, getPlayQuality, QUALITY_RANK, tryUserDefinedSourceToggle } from '@/core/music/utils'
import { requestMsg } from '@/utils/message'
import { getRandom } from '@/utils/common'
import { filterList } from './utils'
import { startPreload } from './preload'
import { preloadLog } from '@/utils/preloadLog'
import BackgroundTimer from 'react-native-background-timer'
import {
  checkIgnoringBatteryOptimization,
  checkNotificationPermission,
  debounceBackgroundTimer,
} from '@/utils/tools'

const createGettingUrlId = (musicInfo: LX.Music.MusicInfo | LX.Download.ListItem) => {
  const tInfo =
    'progress' in musicInfo
      ? musicInfo.metadata.musicInfo.meta.toggleMusicInfo
      : musicInfo.meta.toggleMusicInfo
  return `${musicInfo.id}_${tInfo?.id ?? ''}`
}

const diffCurrentMusicInfo = (curMusicInfo: LX.Music.MusicInfo | LX.Download.ListItem): boolean => {
  return (
    createGettingUrlId(curMusicInfo) != global.lx.gettingUrlId ||
    curMusicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
    playerState.isPlay
  )
}

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/aac': 'aac',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/opus': 'opus',
  'audio/x-mpeg': 'mp3',
  'audio/x-ogg': 'ogg',
  'application/octet-stream': '',
}

const KNOWN_AUDIO_FORMATS = ['mp3', 'flac', 'aac', 'm4a', 'ogg', 'wav', 'opus', 'mflac', 'mgg']

// 加密文件格式黑名单（播放器无法播放）
const ENCRYPTED_EXTENSIONS = new Set([
  'mflac', 'mflac0', 'mgg', 'mgg0', 'mgg1', 'ncm',
  'kgm', 'kgma', 'kgg', 'vpr', 'kwm', 'kwl', 'kwb',
  'kwmv', 'kwac', 'kwring', 'kwshort'
])

// 可播放文件格式白名单
const PLAYABLE_EXTENSIONS = new Set([
  'mp3', 'flac', 'ogg', 'aac', 'm4a', 'wav', 'opus', 'mpeg', 'wma'
])

const isEncryptedFormat = (ext: string): boolean => {
  return ENCRYPTED_EXTENSIONS.has(ext.toLowerCase())
}

const isPlayableFormat = (ext: string): boolean => {
  return PLAYABLE_EXTENSIONS.has(ext.toLowerCase())
}

const validateAudioUrl = async (
  url: string,
  requestedQuality?: LX.Quality,
  musicInfo?: LX.Music.MusicInfo
): Promise<{ valid: boolean; actualQuality?: string; actualSize?: number }> => {
  // Bilibili 源跳过验证（只返回 192k，不做音质匹配）
  if (musicInfo?.source === 'bilibili') {
    console.log(`[URL验证] Bilibili 源，跳过验证`)
    return { valid: true, actualQuality: '192k' }
  }
  
  try {
    console.log(`[URL验证] ========== 开始验证 ==========`)
    console.log(`[URL验证] 请求音质: ${requestedQuality || '未指定'}`)
    
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('HEAD请求超时')), 5000)
    })
    
    const fetchPromise = fetch(url, { 
      method: 'HEAD', 
      headers: { 'User-Agent': 'Mozilla/5.0' }
    })
    
    const resp = await Promise.race([fetchPromise, timeoutPromise])
    
    console.log(`[URL验证] HEAD请求: status=${resp.status}`)
    
    if (!resp.ok) {
      console.log(`[URL验证] ❌ 状态码异常: ${resp.status}，URL无效`)
      console.log(`[URL验证] ========== 验证结束: 无法播放 ==========`)
      return { valid: false }
    }
    
    const cl = resp.headers.get('content-length')
    const contentLength = cl ? parseInt(cl) : 0
    const actualSizeMB = contentLength > 0 ? contentLength / (1024 * 1024) : 0
    console.log(`[URL验证] content-length: ${cl} (${actualSizeMB.toFixed(2)}MB)`)
    
    if (cl && contentLength === 0) {
      console.log(`[URL验证] ❌ 文件大小为0，URL无效`)
      console.log(`[URL验证] ========== 验证结束: 无法播放 ==========`)
      return { valid: false }
    }
    
    const contentType = (resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const contentTypeExt = AUDIO_CONTENT_TYPES[contentType] || ''
    console.log(`[URL验证] content-type: ${contentType} -> ${contentTypeExt || '未知'}`)
    
    let realFileName = ''
    const contentDisposition = resp.headers.get('content-disposition')
    if (contentDisposition) {
      const filenameMatch = contentDisposition.match(/filename[*]?=(?:UTF-8''|")?([^";\s]+)/i)
      if (filenameMatch) {
        realFileName = decodeURIComponent(filenameMatch[1].replace(/"/g, ''))
      }
    }
    console.log(`[URL验证] Content-Disposition: ${contentDisposition || '无'}`)
    console.log(`[URL验证] 真实文件名: ${realFileName || '无'}`)
    
    let urlExt = ''
    
    // 1. 优先使用Content-Disposition中的文件名扩展名（最准确）
    if (realFileName) {
      const realFileExt = realFileName.split('.').pop()?.toLowerCase() || ''
      if (realFileExt) {
        urlExt = realFileExt
        console.log(`[URL验证] 扩展名来源: Content-Disposition -> ${urlExt}`)
      }
    }
    
    // 2. 如果Content-Disposition没有有效扩展名，使用URL扩展名
    if (!urlExt && url) {
      const urlWithoutQuery = url.split('?')[0]
      const urlParts = urlWithoutQuery.split('.')
      const urlExtCandidate = urlParts.length > 1 ? urlParts[urlParts.length - 1] : ''
      if (urlExtCandidate) {
        urlExt = urlExtCandidate.toLowerCase()
        console.log(`[URL验证] 扩展名来源: URL路径 -> ${urlExt}`)
      }
    }
    
    // 3. 最后使用Content-Type
    if (!urlExt && contentTypeExt) {
      urlExt = contentTypeExt
      console.log(`[URL验证] 扩展名来源: Content-Type -> ${urlExt}`)
    }
    
    console.log(`[URL验证] 最终扩展名: ${urlExt || '未知'}`)
    
    // 最高优先级：加密格式黑名单检测
    if (urlExt && isEncryptedFormat(urlExt)) {
      console.log(`[URL验证] ❌ 检测到加密格式: ${urlExt} (黑名单)`)
      console.log(`[URL验证] ========== 验证结束: 无法播放 ==========`)
      return { valid: false }
    }
    
    // 白名单检测：不在白名单中的格式也不播放
    if (urlExt && !isPlayableFormat(urlExt)) {
      console.log(`[URL验证] ❌ 格式不在白名单: ${urlExt}`)
      console.log(`[URL验证] 白名单: ${Array.from(PLAYABLE_EXTENSIONS).join(', ')}`)
      console.log(`[URL验证] ========== 验证结束: 无法播放 ==========`)
      return { valid: false }
    }
    
    console.log(`[URL验证] ✅ 格式检测通过: ${urlExt}`)
    
    // 文件大小匹配机制
    if (requestedQuality && musicInfo && actualSizeMB > 0) {
      const qualitySizes = (musicInfo.meta as any)?._qualitys || {}
      const expectedSizeStr = qualitySizes[requestedQuality]?.size
      if (expectedSizeStr) {
        const expectedSizeMB = typeof expectedSizeStr === 'string' 
          ? parseFloat(expectedSizeStr) 
          : expectedSizeStr / (1024 * 1024)
        
        const sizeDiff = Math.abs(actualSizeMB - expectedSizeMB)
        const sizeRatio = actualSizeMB / expectedSizeMB
        
        if (sizeRatio < 0.8 || sizeRatio > 1.2) {
          let closestQuality = requestedQuality
          let smallestDiff = Infinity
          for (const [q, info] of Object.entries(qualitySizes)) {
            const qSizeStr = (info as any)?.size
            if (!qSizeStr) continue
            const qSizeMB = typeof qSizeStr === 'string' ? parseFloat(qSizeStr) : qSizeStr / (1024 * 1024)
            const diff = Math.abs(actualSizeMB - qSizeMB)
            if (diff < smallestDiff) {
              smallestDiff = diff
              closestQuality = q
            }
          }
          return { valid: true, actualQuality: closestQuality, actualSize: actualSizeMB }
        }
      } else {
        // 请求的音质不在列表中，用所有可用音质匹配
        let closestQuality = requestedQuality
        let smallestDiff = Infinity
        for (const [q, info] of Object.entries(qualitySizes)) {
          const qSizeStr = (info as any)?.size
          if (!qSizeStr) continue
          const qSizeMB = typeof qSizeStr === 'string' ? parseFloat(qSizeStr) : qSizeStr / (1024 * 1024)
          const diff = Math.abs(actualSizeMB - qSizeMB)
          if (diff < smallestDiff) {
            smallestDiff = diff
            closestQuality = q
          }
        }
        if (closestQuality !== requestedQuality) {
          return { valid: true, actualQuality: closestQuality, actualSize: actualSizeMB }
        }
      }
    }
    
    console.log(`[URL验证] ========== 验证结束: 通过 ==========`)
    return { valid: true, actualQuality: requestedQuality, actualSize: actualSizeMB }
  } catch (e) {
    console.log(`[URL验证] ⚠️ 请求异常，放行: ${e}`)
    return { valid: true }
  }
}

type FailureStrategy = 'togglePlatform' | 'lowerQuality' | 'toggleSource' | 'playNext'

export const executeFailureStrategy = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh: boolean,
  error: any,
  triedUrls?: Set<string>,
  startIndex = 0
): Promise<{ url: string; index: number } | null> => {
  if (!triedUrls) triedUrls = new Set()
  const strategies = (settingState.setting['player.failureStrategy'] ?? []) as FailureStrategy[]
  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  
  // Bilibili 源：播放失败直接播放下一首
  if (currentMusicInfo?.source === 'bilibili') {
    console.log('[播放策略] Bilibili 源，直接播放下一首')
    setStatusText('播放下一首...')
    void playNext(true)
    return null
  }
  
  const isOnline =
    currentMusicInfo &&
    'meta' in currentMusicInfo &&
    '_qualitys' in ((currentMusicInfo as any).meta ?? {})

  const 播放策略名称: Record<string, string> = {
    togglePlatform: '切换平台',
    lowerQuality: '降低音质',
    toggleSource: '切换音源',
    playNext: '播放下一首',
  }

  console.log('[播放策略] ====== 播放失败，开始执行失败策略 ======')
  console.log('[播放策略] 原始设置值:', JSON.stringify(settingState.setting['player.failureStrategy']))
  console.log('[播放策略] 解析后策略队列:', strategies.map(s => 播放策略名称[s] || s))
  console.log('[播放策略] 当前音质偏好:', settingState.setting['player.playQuality'])
  console.log('[播放策略] 自动换音源:', settingState.setting['player.enableAutoToggleSource'] ? '开启' : '关闭', '| 最大尝试次数:', settingState.setting['player.toggleSourceMaxRetry'])
  console.log('[播放策略] 歌曲:', (currentMusicInfo as any)?.name, '| 当前音源:', (currentMusicInfo as any)?.source, '| 是否在线:', isOnline ? '是' : '否')
  console.log('[播放策略] 错误信息:', error?.message ?? error)

  for (let i = startIndex; i < strategies.length; i++) {
    const strategy = strategies[i]
    if (global.lx.isPlayedStop || currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) {
      console.log('[播放策略] 播放已停止或歌曲已切换，终止策略执行')
      return null
    }

    console.log(`[播放策略] ---- 执行策略 ${i + 1}/${strategies.length}: ${播放策略名称[strategy] || strategy} ----`)

    switch (strategy) {
      case 'togglePlatform': {
        if (!isOnline) {
          console.log('[播放策略] [切换平台] 非在线歌曲，跳过')
          break
        }
        try {
          setStatusText('尝试切换平台...')
          const otherSources = await getOtherSource(musicInfo)
          console.log('[播放策略] [切换平台] 可用其他平台:', otherSources.map((s: any) => s.source))
          for (const source of otherSources) {
            if (global.lx.isPlayedStop || currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) {
              console.log('[播放策略] [切换平台] 播放已停止或歌曲已切换，终止')
              return null
            }
            try {
              setStatusText(`尝试切换平台 ${source.source}`)
              console.log('[播放策略] [切换平台] >>> 正在尝试平台:', source.source, '| 歌曲:', source.name, '| 歌手:', source.singer)
              const url = await getMusicUrl({
                musicInfo: source,
                isRefresh,
                allowToggleSource: false,
              })
              if (url && !triedUrls!.has(url)) {
                const { valid: isValid } = await validateAudioUrl(url)
                if (!isValid) {
                  console.log('[播放策略] [切换平台]', source.source, 'URL不可播放，跳过')
                  triedUrls!.add(url)
                  continue
                }
                triedUrls!.add(url)
                console.log('[播放策略] [切换平台] 成功! 平台:', source.source)
                setStatusText(`切换到 ${source.source} 成功`)
                // 更新实际播放源
                if (playerState.playMusicInfo.musicInfo) {
                  ;(playerState.playMusicInfo.musicInfo as any).source = source.source
                  console.log(`[播放策略] 更新 source: ${source.source}`)
                }
                return { url, index: i }
              }
              if (url) {
                console.log('[播放策略] [切换平台]', source.source, '返回已尝试URL，跳过')
              }
            } catch (e: any) {
              console.log('[播放策略] [切换平台]', source.source, '失败:', e?.message)
            }
          }
          console.log('[播放策略] [切换平台] 所有平台均失败，继续下一个策略')
        } catch (e: any) {
          console.log('[播放策略] [切换平台] 失败:', e?.message)
        }
        break
      }
      case 'lowerQuality': {
        if (!isOnline) {
          console.log('[播放策略] [降低音质] 非在线歌曲，跳过')
          break
        }
        try {
          const onlineInfo = currentMusicInfo as LX.Music.MusicInfoOnline
          const preferredQuality = playerState.playQuality || settingState.setting['player.playQuality']
          const availableQualities = Object.keys(onlineInfo.meta._qualitys ?? {}) as LX.Quality[]
          const sortedQualities = availableQualities
            .filter((q) => QUALITY_RANK.includes(q))
            .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))
          const preferredIndex = QUALITY_RANK.indexOf(preferredQuality)
          const lowerQualities = sortedQualities.filter((q) => {
            const idx = QUALITY_RANK.indexOf(q)
            return preferredIndex >= 0 ? idx > preferredIndex : true
          })

          console.log('[播放策略] [降低音质] 当前音质:', preferredQuality, '| 可降级:', lowerQualities)

          for (const quality of lowerQualities) {
            if (global.lx.isPlayedStop || currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) {
              console.log('[播放策略] [降低音质] 播放已停止，终止')
              return null
            }
            try {
              setStatusText(`尝试降级音质 ${quality}`)
              const url = await getMusicUrl({
                musicInfo,
                quality,
                isRefresh,
                allowToggleSource: false,
              })
              if (url && !triedUrls!.has(url)) {
                const { valid: isValid } = await validateAudioUrl(url, quality, currentMusicInfo as LX.Music.MusicInfo)
                if (!isValid) {
                  console.log(`[播放策略] [降低音质] ${quality} URL不可播放，跳过`)
                  triedUrls!.add(url)
                  continue
                }
                triedUrls!.add(url)
                console.log(`[播放策略] [降低音质] 成功! 降级到: ${quality}`)
                setStatusText(`降级到 ${quality} 成功`)
                return { url, index: i }
              }
              if (url) {
                console.log(`[播放策略] [降低音质] ${quality} 返回已尝试URL，跳过`)
              }
            } catch {
              console.log(`[播放策略] [降低音质] ${quality} 失败，尝试下一个`)
              continue
            }
          }
          console.log('[播放策略] [降低音质] 所有可降级音质均失败')
        } catch (e: any) {
          console.log('[播放策略] [降低音质] 异常:', e?.message)
        }
        break
      }
      case 'toggleSource': {
        if (!isOnline) {
          console.log('[播放策略] [切换音源] 非在线歌曲，跳过')
          break
        }
        if (!settingState.setting['player.enableAutoToggleSource']) {
          console.log('[播放策略] [切换音源] 自动换音源已关闭，跳过')
          break
        }
        try {
          setStatusText('尝试切换音源...')
          const maxRetry = settingState.setting['player.toggleSourceMaxRetry'] ?? 5
          console.log('[播放策略] [切换音源] 最大尝试次数:', maxRetry)
          const result = await tryUserDefinedSourceToggle({
            musicInfo: currentMusicInfo as LX.Music.MusicInfoOnline,
            isRefresh,
            maxRetry,
            onToggleSource: (mInfo) => {
              if (currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) return
              console.log('[播放策略] [切换音源] >>> 正在尝试插件:', mInfo?.source, '| 歌曲:', mInfo?.name)
              setStatusText(`尝试切换音源 ${mInfo?.source || ''}`)
            },
          })
          if (result.url) {
            triedUrls!.add(result.url)
            const resultSource = (result.musicInfo as any)?.source
            console.log('[播放策略] [切换音源] 成功! 插件:', resultSource)
            setStatusText(`切换音源成功`)
            // 更新实际播放源
            if (resultSource && playerState.playMusicInfo.musicInfo) {
              ;(playerState.playMusicInfo.musicInfo as any).source = resultSource
              console.log(`[播放策略] 更新 source: ${resultSource}`)
            }
            return { url: result.url, index: i }
          }
          console.log('[播放策略] [切换音源] 所有插件均失败，继续下一个策略')
        } catch (e: any) {
          console.log('[播放策略] [切换音源] 失败:', e?.message)
        }
        break
      }
      case 'playNext': {
        console.log('[播放策略] [播放下一首] 执行播放下一首')
        setStatusText('播放下一首...')
        void playNext(true)
        return null
      }
    }
  }

  console.log('[播放策略] ====== 所有策略执行完毕，均未成功 ======')
  throw error
}

const createDelayNextTimeout = (delay: number) => {
  let timeout: number | null
  const clearDelayNextTimeout = () => {
    if (timeout) {
      BackgroundTimer.clearTimeout(timeout)
      timeout = null
    }
  }

  const addDelayNextTimeout = () => {
    clearDelayNextTimeout()
    timeout = BackgroundTimer.setTimeout(() => {
      timeout = null
      if (global.lx.isPlayedStop) return
      void playNext(true)
    }, delay)
  }

  return {
    clearDelayNextTimeout,
    addDelayNextTimeout,
  }
}
const { addDelayNextTimeout, clearDelayNextTimeout } = createDelayNextTimeout(5000)
const { addDelayNextTimeout: addLoadTimeout, clearDelayNextTimeout: clearLoadTimeout } =
  createDelayNextTimeout(30000)

let cancelDelayRetry: (() => void) | null = null
const delayRetry = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false
): Promise<string | null> => {
  return new Promise<string | null>((resolve, reject) => {
    const time = getRandom(2, 6)
    setStatusText(global.i18n.t('player__getting_url_delay_retry', { time }))
    const tiemout = setTimeout(() => {
      getMusicPlayUrl(musicInfo, isRefresh, true)
        .then((result) => {
          cancelDelayRetry = null
          setStatusText('')
          resolve(result)
        })
        .catch(async (err: any) => {
          cancelDelayRetry = null
          reject(err)
        })
    }, time * 1000)
    cancelDelayRetry = () => {
      clearTimeout(tiemout)
      cancelDelayRetry = null
      resolve(null)
    }
  })
}

const getMusicPlayUrl = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh = false,
  isRetryed = false
): Promise<string | null> => {
  console.log(`[getMusicPlayUrl] ========== 开始 ==========`)
  console.log(`[getMusicPlayUrl] isRefresh: ${isRefresh}, isRetryed: ${isRetryed}`)
  // this.musicInfo.url = await getMusicPlayUrl(targetSong, type)
  setStatusText(global.i18n.t('player__getting_url'))
  addLoadTimeout()

  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo
  const isWebDAVMusic = 'webdav' in currentMusicInfo.meta && (currentMusicInfo.meta as any).webdav === true
  
  if (isWebDAVMusic) {
    const webdavPath = settingState.setting['webdav.downloadPath']
    let configuredDownloadDir = ''
    if (webdavPath && typeof webdavPath === 'string' && webdavPath.trim()) {
      configuredDownloadDir = webdavPath.trim()
    } else {
      const { getWebDAVPrivateDirectory } = await import('@/utils/fs')
      configuredDownloadDir = getWebDAVPrivateDirectory()
    }
    const fileName = currentMusicInfo.meta.fileName
    
    const existingFilePath = currentMusicInfo.meta.filePath
    let filePathToCheck = existingFilePath || `${configuredDownloadDir}/${fileName}`
    
    const { existsFile } = await import('@/utils/fs')
    let fileExists = await existsFile(filePathToCheck)
    
    if (!fileExists && existingFilePath) {
      const alternativePath = `${configuredDownloadDir}/${fileName}`
      filePathToCheck = alternativePath
      fileExists = await existsFile(filePathToCheck)
    }
    
    if (!fileExists) {
      setStatusText('正在下载歌曲...')
      webDAVLog?.info('getMusicPlayUrl: WebDAV file not found, starting download', { musicId: currentMusicInfo.id, expectedPath: filePathToCheck })
    }
  }

  // const type = getPlayType(settingState.setting['player.isPlayHighQuality'], musicInfo)
  let toggleMusicInfo = currentMusicInfo.meta.toggleMusicInfo

  console.log(`[getMusicPlayUrl] 调用 getMusicUrl, 偏好音质: ${playerState.playQuality}`)
  
  return (
    toggleMusicInfo
      ? getMusicUrl({
          musicInfo: toggleMusicInfo,
          isRefresh,
          allowToggleSource: false,
        })
      : Promise.reject(new Error('not found'))
  )
    .catch(async () => {
      return getMusicUrl({
        musicInfo,
        isRefresh,
        onToggleSource(mInfo) {
          if (diffCurrentMusicInfo(musicInfo)) return
          setStatusText(global.i18n.t('toggle_source_try'))
        },
      })
    })
    .then(async (url) => {
      console.log(`[getMusicPlayUrl] ========== .then() 执行 ==========`)
      console.log(`[getMusicPlayUrl] 返回的 URL: ${url ? url.substring(0, 50) + '...' : 'null'}`)
      console.log(`[getMusicPlayUrl] 当前 playQuality: ${playerState.playQuality}`)
      
      // 当 isRefresh=true (音质切换) 时，只检查歌曲是否切换，不检查播放状态
      const hasMusicChanged = createGettingUrlId(musicInfo) != global.lx.gettingUrlId ||
        musicInfo.id != playerState.playMusicInfo.musicInfo?.id
      if (global.lx.isPlayedStop || (!isRefresh && hasMusicChanged)) {
        console.log(`[getMusicPlayUrl] ❌ 播放已停止或歌曲已切换，返回 null`)
        return null
      }
      if (!url) {
        console.log(`[getMusicPlayUrl] ❌ URL 为空，返回 null`)
        return null
      }

      console.log(`[音质验证] ========== URL验证 ==========`)
      console.log(`[音质验证] 歌曲: ${currentMusicInfo.name}`)
      console.log(`[音质验证] 偏好音质: ${playerState.playQuality}`)

      const { valid: isValid, actualQuality, actualSize } = await validateAudioUrl(url, playerState.playQuality, currentMusicInfo as LX.Music.MusicInfo)
      if (!isValid) {
        console.log(`[音质验证] ❌ URL验证失败，触发降级策略`)
        setStatusText('URL验证失败，尝试降级...')
        const strategyResult = await executeFailureStrategy(musicInfo, isRefresh, new Error('URL验证失败'))
        return strategyResult?.url ?? null
      }

      if (actualQuality && actualQuality !== playerState.playQuality) {
        console.log(`[音质验证] ⚠️ 音质不匹配! 请求 ${playerState.playQuality} 实际 ${actualQuality}`)
        playerAction.setPlayQuality(actualQuality as LX.Quality)
      }

      console.log(`[音质验证] ✅ URL验证通过`)
      return url
    })
    .catch(async (err) => {
      console.log(`[getMusicPlayUrl] ========== .catch() 执行 ==========`)
      console.log(`[getMusicPlayUrl] 错误: ${err?.message || err}`)
      
      const hasMusicChanged = createGettingUrlId(musicInfo) != global.lx.gettingUrlId ||
        musicInfo.id != playerState.playMusicInfo.musicInfo?.id
      if (
        global.lx.isPlayedStop ||
        (!isRefresh && hasMusicChanged) ||
        err.message == requestMsg.cancelRequest
      ) {
        console.log(`[getMusicPlayUrl] ❌ 播放已停止或歌曲已切换，返回 null`)
        return null
      }

      if (err.message == requestMsg.tooManyRequests) {
        console.log(`[getMusicPlayUrl] ⚠️ 请求频率超限，延迟重试`)
        return delayRetry(musicInfo, isRefresh)
      }

      console.log(`[getMusicPlayUrl] 执行失败策略`)
      const strategyResult = await executeFailureStrategy(musicInfo, isRefresh, err)
      return strategyResult?.url ?? null
    })
}

export const setMusicUrl = (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh?: boolean
) => {
  console.log(`[setMusicUrl] ========== 开始 ==========`)
  console.log(`[setMusicUrl] 歌曲: ${(musicInfo as any).name || '未知'}`)
  console.log(`[setMusicUrl] isRefresh: ${isRefresh}`)
  console.log(`[setMusicUrl] 当前偏好音质: ${playerState.playQuality}`)
  
  // addLoadTimeout()
  if (!isRefresh && !diffCurrentMusicInfo(musicInfo)) {
    console.log(`[setMusicUrl] ❌ diffCurrentMusicInfo 返回 false，跳过`)
    return
  }
  console.log(`[setMusicUrl] ✅ 开始获取 URL`)
  
  if (cancelDelayRetry) cancelDelayRetry()
  global.lx.gettingUrlId = createGettingUrlId(musicInfo)
  console.log(`[setMusicUrl] 调用 getMusicPlayUrl...`)
  void getMusicPlayUrl(musicInfo, isRefresh)
    .then((url) => {
      console.log(`[setMusicUrl] .then() 执行, URL: ${url ? url.substring(0, 50) + '...' : 'null'}`)
      if (!url) {
        console.log(`[setMusicUrl] ❌ URL 为空，不播放`)
        return
      }
      const currentMusicInfo = playerState.playMusicInfo.musicInfo
      if (musicInfo.id === currentMusicInfo?.id) {
        console.log(`[播放] ========== 最终播放信息 ==========`)
        console.log(`[播放] 歌曲: ${currentMusicInfo.name} - ${currentMusicInfo.singer}`)
        console.log(`[播放] 实际播放音质: ${playerState.playQuality}`)
        console.log(`[播放] URL: ${url ? url.substring(0, 80) + '...' : 'undefined'}`)
        console.log(`[播放] ====================================`)
        
        global.lx.gettingUrlId = ''
        clearLoadTimeout()
        setStatusText('')
        
        const isWebDAVMusic = 'webdav' in currentMusicInfo.meta && (currentMusicInfo.meta as any).webdav === true
        if (isWebDAVMusic) {
          void setStop().then(() => {
            setResource(currentMusicInfo, url, playerState.progress.nowPlayTime)
          })
        } else {
          setResource(currentMusicInfo, url, playerState.progress.nowPlayTime)
        }
        
        preloadLog.info(`Current song URL ready, triggering preload`)
        startPreload()
      } else {
        setStatusText('')
      }
    })
    .catch((err: any) => {
      console.log(err)
      setStatusText(err.message as string)
      global.app_event.error()
      void playNext(true)
    })
    .finally(() => {
      if (musicInfo.id === playerState.playMusicInfo.musicInfo?.id && global.lx.gettingUrlId) {
        global.lx.gettingUrlId = ''
        clearLoadTimeout()
      }
    })
}

const handleRestorePlay = async (restorePlayInfo: LX.Player.SavedPlayInfo) => {
  const musicInfo = playerState.playMusicInfo.musicInfo
  if (!musicInfo) return

  setTimeout(() => {
    global.app_event.setProgress(
      settingState.setting['player.isSavePlayTime'] ? restorePlayInfo.time : 0,
      restorePlayInfo.maxTime
    )
  })

  const playMusicInfo = playerState.playMusicInfo

  void initTrackInfo(musicInfo, playerState.musicInfo)

  void getPicPath({ musicInfo, listId: playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    )
      return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  })

  void getLyricInfo({ musicInfo })
    .then((lyricInfo) => {
      if (musicInfo.id != playMusicInfo.musicInfo?.id) return
      setMusicInfo({
        lrc: lyricInfo.lyric,
        tlrc: lyricInfo.tlyric,
        lxlrc: lyricInfo.lxlyric,
        rlrc: lyricInfo.rlyric,
        rawlrc: lyricInfo.rawlrcInfo.lyric,
      })
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      console.log(err)
      if (musicInfo.id != playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)
}

const debouncePlay = debounceBackgroundTimer((musicInfo: LX.Player.PlayMusic) => {
  setMusicUrl(musicInfo)

  void getPicPath({ musicInfo, listId: playerState.playMusicInfo.listId }).then((url: string) => {
    if (
      musicInfo.id != playerState.playMusicInfo.musicInfo?.id ||
      playerState.musicInfo.pic == url ||
      playerState.loadErrorPicUrl == url
    )
      return
    setMusicInfo({ pic: url })
    global.app_event.picUpdated()
  })

  void getLyricInfo({ musicInfo })
    .then((lyricInfo) => {
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setMusicInfo({
        lrc: lyricInfo.lyric,
        tlrc: lyricInfo.tlyric,
        lxlrc: lyricInfo.lxlyric,
        rlrc: lyricInfo.rlyric,
        rawlrc: lyricInfo.rawlrcInfo.lyric,
      })
      global.app_event.lyricUpdated()
    })
    .catch((err) => {
      console.log(err)
      if (musicInfo.id != playerState.playMusicInfo.musicInfo?.id) return
      setStatusText(global.i18n.t('lyric__load_error'))
    })
}, 200)

export const handlePlay = async () => {
  if (!isInitialized()) {
    await checkNotificationPermission()
    void checkIgnoringBatteryOptimization()
    await playerInitial({
      volume: settingState.setting['player.volume'],
      playRate: settingState.setting['player.playbackRate'],
      cacheSize: settingState.setting['player.cacheSize']
        ? parseInt(settingState.setting['player.cacheSize'])
        : 0,
      isHandleAudioFocus: settingState.setting['player.isHandleAudioFocus'],
      isEnableAudioOffload: settingState.setting['player.isEnableAudioOffload'],
    })
  }

  global.lx.playerError = false
  global.lx.isPlayedStop &&= false
  resetRandomNextMusicInfo()

  // 重置音质为全局默认（仅当前歌曲的音质切换不影响下一首）
  const globalDefaultQuality = settingState.setting['player.playQuality']
  if (playerState.playQuality !== globalDefaultQuality) {
    console.log(`[切歌] 重置音质: ${playerState.playQuality} -> ${globalDefaultQuality}`)
    playerAction.setPlayQuality(globalDefaultQuality)
  }

  if (global.lx.restorePlayInfo) {
    void handleRestorePlay(global.lx.restorePlayInfo)
    global.lx.restorePlayInfo = null
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const musicInfo = playMusicInfo.musicInfo

  if (!musicInfo) return

  await setStop()
  global.app_event.pause()

  clearDelayNextTimeout()
  clearLoadTimeout()

  if (settingState.setting['player.togglePlayMethod'] == 'random' && !playMusicInfo.isTempPlay)
    addPlayedList(playMusicInfo as LX.Player.PlayMusicInfo)

  debouncePlay(musicInfo)
}

/**
 * Play song in list
 * @param listId list id
 * @param index song position to play
 */
export const playList = async (listId: string, index: number) => {
  const prevListId = playerState.playInfo.playerListId
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList'] || prevListId != listId)
    clearPlayedList()
  clearTempPlayeList()
  await handlePlay()
}

const handleToggleStop = async () => {
  await stop()
  setTimeout(() => {
    setPlayMusicInfo(null, null)
  })
}

const randomNextMusicInfo = {
  info: null as LX.Player.PlayMusicInfo | null,
  // index: -1,
}
export const resetRandomNextMusicInfo = () => {
  if (randomNextMusicInfo.info) {
    randomNextMusicInfo.info = null
    // randomNextMusicInfo.index = -1
  }
}

export const getNextPlayMusicInfo = async (): Promise<LX.Player.PlayMusicInfo | null> => {
  if (playerState.tempPlayList.length) {
  const playMusicInfo = playerState.tempPlayList[0]
  return playMusicInfo
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) return randomNextMusicInfo.info

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  // console.log(playInfo.playerListId)
  const currentListId = playInfo.playerListId
  if (!currentListId) return null
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo!.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) + 1;
      index < playedList.length;
      index++
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) return playedList[index]
  }
  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) return null
  // let currentIndex: number = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  switch (togglePlayMethod) {
    case 'listLoop':
    case 'heartbeat':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      return null
  }
  if (nextIndex < 0) return null

  const nextPlayMusicInfo = {
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  }

  if (togglePlayMethod == 'random') {
    randomNextMusicInfo.info = nextPlayMusicInfo
    // randomNextMusicInfo.index = nextIndex
  }
  return nextPlayMusicInfo
}

const handlePlayNext = async (playMusicInfo: LX.Player.PlayMusicInfo) => {
  setPlayMusicInfo(playMusicInfo.listId, playMusicInfo.musicInfo, playMusicInfo.isTempPlay)
  await handlePlay()
}
/**
 * Play next song
 * @param isAutoToggle whether auto toggle
 * @returns
 */
export const playNext = async (isAutoToggle = false): Promise<void> => {
  if (playerState.tempPlayList.length) {
    const playMusicInfo = playerState.tempPlayList[0]
    removeTempPlayList(0)
    await handlePlayNext(playMusicInfo)
    return
  }

  if (playerState.playMusicInfo.musicInfo == null) return null

  if (randomNextMusicInfo.info) {
    const randomInfo = randomNextMusicInfo.info
    randomNextMusicInfo.info = null
    await handlePlayNext(randomInfo)
    return
  }

  const playMusicInfo = playerState.playMusicInfo
  const playInfo = playerState.playInfo
  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList

  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) + 1;
      index < playedList.length;
      index++
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index < playedList.length) {
      await handlePlayNext(playedList[index])
      return
    }
  }
  if (randomNextMusicInfo.info) {
    await handlePlayNext(randomNextMusicInfo.info)
    return
  }
  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: true,
  })

  if (!filteredList.length) {
    if (currentList.length > 0) {
      const nextIndex = (playInfo.playerPlayIndex + 1) % currentList.length
      await handlePlayNext({
        musicInfo: currentList[nextIndex],
        listId: currentListId,
        isTempPlay: false,
      })
      return
    }
    return handleToggleStop()
  }
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex

  let togglePlayMethod = settingState.setting['player.togglePlayMethod']
  if (!isAutoToggle) {
    switch (togglePlayMethod) {
      case 'list':
      case 'singleLoop':
      case 'none':
      case 'heartbeat':
        togglePlayMethod = 'listLoop' as any
    }
  }
  switch (togglePlayMethod) {
    case 'listLoop':
    case 'heartbeat':
      nextIndex = playerIndex === filteredList.length - 1 ? 0 : playerIndex + 1
      break
    case 'random':
      nextIndex = getRandom(0, filteredList.length)
      break
    case 'list':
      nextIndex = playerIndex === filteredList.length - 1 ? -1 : playerIndex + 1
      break
    case 'singleLoop':
      break
    default:
      nextIndex = -1
      return
  }
  if (nextIndex < 0) return

  await handlePlayNext({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * Play previous song
 */
export const playPrev = async (isAutoToggle = false): Promise<void> => {
  const playMusicInfo = playerState.playMusicInfo
  if (playMusicInfo.musicInfo == null) return handleToggleStop()
  const playInfo = playerState.playInfo

  const currentListId = playInfo.playerListId
  if (!currentListId) return handleToggleStop()
  const currentList = getList(currentListId)

  const playedList = playerState.playedList
  if (playedList.length) {
    let currentId: string
    if (playMusicInfo.isTempPlay) {
      const musicInfo = currentList[playInfo.playerPlayIndex]
      if (musicInfo) currentId = musicInfo.id
    } else {
      currentId = playMusicInfo.musicInfo.id
    }
    let index
    for (
      index = playedList.findIndex((m) => m.musicInfo.id === currentId) - 1;
      index > -1;
      index--
    ) {
      const playMusicInfo = playedList[index]
      const currentId = playMusicInfo.musicInfo.id
      if (playMusicInfo.listId == currentListId && !currentList.some((m) => m.id === currentId)) {
        removePlayedList(index)
        continue
      }
      break
    }

    if (index > -1) {
      await handlePlayNext(playedList[index])
      return
    }
  }

  let { filteredList, playerIndex } = await filterList({
    listId: currentListId,
    list: currentList,
    playedList,
    playerMusicInfo: currentList[playInfo.playerPlayIndex],
    isNext: false,
  })
  if (!filteredList.length) return handleToggleStop()

  // let currentIndex = filteredList.indexOf(currentList[playInfo.playerPlayIndex])
  if (playerIndex == -1 && filteredList.length) playerIndex = 0
  let nextIndex = playerIndex
  if (!playMusicInfo.isTempPlay) {
    let togglePlayMethod = settingState.setting['player.togglePlayMethod']
    if (!isAutoToggle) {
      switch (togglePlayMethod) {
        case 'list':
        case 'singleLoop':
        case 'none':
        case 'heartbeat':
          togglePlayMethod = 'listLoop' as any
      }
    }
    switch (togglePlayMethod) {
      case 'random':
        nextIndex = getRandom(0, filteredList.length)
        break
      case 'listLoop':
      case 'list':
      case 'heartbeat':
        nextIndex = playerIndex === 0 ? filteredList.length - 1 : playerIndex - 1
        break
      case 'singleLoop':
        break
      default:
        nextIndex = -1
        return
    }
    if (nextIndex < 0) return
  }

  await handlePlayNext({
    musicInfo: filteredList[nextIndex],
    listId: currentListId,
    isTempPlay: false,
  })
}

/**
 * Resume playback
 */
export const play = () => {
  if (playerState.playMusicInfo.musicInfo == null) return
  
  const currentMusicInfo = playerState.playMusicInfo.musicInfo
  const currentId = 'progress' in currentMusicInfo 
    ? currentMusicInfo.metadata.musicInfo.id 
    : currentMusicInfo.id
  
  const loadedTrackId = global.lx.playerTrackId || ''
  const isTrackMismatch = !isEmpty() && !loadedTrackId.startsWith(currentId)
  
  if (isEmpty() || isTrackMismatch) {
    if (createGettingUrlId(currentMusicInfo) != global.lx.gettingUrlId)
      setMusicUrl(currentMusicInfo)
    return
  }
  setStatusText('')
  void setPlay()
}

/**
 * Pause playback
 */
export const pause = async () => {
  await setPause()
}

/**
 * Stop playback
 */
export const stop = async () => {
  await setStop()
  setTimeout(() => {
    global.app_event.stop()
  })
}

/**
 * Toggle play/pause
 */
export const togglePlay = () => {
  global.lx.isPlayedStop &&= false
  if (playerState.isPlay) {
    void pause()
  } else {
    play()
  }
}

/**
 * Collect current playing song
 */
export const collectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void addListMusics(
    LIST_IDS.LOVE,
    [
      'progress' in playerState.playMusicInfo.musicInfo
        ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
        : playerState.playMusicInfo.musicInfo,
    ],
    settingState.setting['list.addMusicLocationType']
  )
}

/**
 * Uncollect current playing song
 */
export const uncollectMusic = () => {
  if (!playerState.playMusicInfo.musicInfo) return
  void removeListMusics(LIST_IDS.LOVE, [
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo.id
      : playerState.playMusicInfo.musicInfo.id,
  ])
}

/**
 * Dislike current playing song
 */
export const dislikeMusic = async () => {
  if (!playerState.playMusicInfo.musicInfo) return
  const minfo =
    'progress' in playerState.playMusicInfo.musicInfo
      ? playerState.playMusicInfo.musicInfo.metadata.musicInfo
      : playerState.playMusicInfo.musicInfo
  await addDislikeInfo([{ name: minfo.name, singer: minfo.singer }])
  await playNext(true)
}

/**
 * Headless playlist switch - state update only, no TrackPlayer calls
 * Used by WebViewSyncManager to switch tracks without triggering native audio chain
 */
export const playListHeadlessServer = (listId: string, index: number) => {
  setPlayListId(listId)
  setPlayMusicInfo(listId, getList(listId)[index])
  if (settingState.setting['player.isAutoCleanPlayedList'])
    clearPlayedList()
  clearTempPlayeList()
}
