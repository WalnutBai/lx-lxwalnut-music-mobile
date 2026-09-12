import { setStatusText } from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import settingState from '@/store/setting/state'
import downloadState from '@/store/download/state'
import {
  getOtherSource,
  getPreferredQuality,
  QUALITY_RANK,
  tryUserDefinedSourceToggle,
  buildLyricInfo,
} from '@/core/music/utils'
import { getMusicUrl } from '@/core/music'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { invalidateMusicUrl } from '@/utils/data'
import { requestMsg } from '@/utils/message'
import { existsFile, readDir, stat } from '@/utils/fs'
import { filterFileName } from '@/utils'
import { readLyric, readPic } from '@/utils/localMediaMetadata'
import { setMusicInfo } from '@/core/player/playInfo'

export type FailureStrategy = 'togglePlatform' | 'lowerQuality' | 'toggleSource' | 'playNext'

export type FailureStrategyResult = {
  url: string
  index: number
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  actualSource: string | null
}

// 记录已尝试过本地文件播放的歌曲ID，防止因文件损坏导致死循环
const locallyRetriedSongs = new Set<string>()

const isOnlineMusic = (musicInfo: any): boolean => {
  return musicInfo && 'meta' in musicInfo && '_qualitys' in (musicInfo.meta ?? {})
}

const isShouldStop = (currentMusicInfo: any): boolean => {
  return global.lx.isPlayedStop || currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id
}
const syncConfirmedQuality = (
  requestedQuality: LX.Quality,
  actualQuality?: string,
  qualityConfidence?: 'confirmed' | 'suspected'
) => {
  // 仅 confirmed 才写回实际音质（策略链内部行为，保持原有设计不变）。
  if (
    qualityConfidence !== 'confirmed' ||
    !actualQuality ||
    !QUALITY_RANK.includes(actualQuality as LX.Quality)
  ) {
    return playerState.playQuality || requestedQuality
  }

  const effectiveQuality = actualQuality as LX.Quality
  if (playerState.playQuality !== effectiveQuality) {
    playerAction.setPlayQuality(effectiveQuality)
  }
  return effectiveQuality
}

/**
 * 同源重取：清当前音质缓存 → 重新获取 → 校验
 * 作为失败策略链的硬编码前置步骤，在所有用户配置策略之前执行
 */
const tryRefreshSameSource = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any
): Promise<FailureStrategyResult | null> => {
  console.log(
    `[播放策略] [同源重取] 进入检查: isOnline=${isOnlineMusic(currentMusicInfo)}, source=${currentMusicInfo?.source}, hasQualitys=${!!currentMusicInfo?.meta?._qualitys}`
  )
  if (!isOnlineMusic(currentMusicInfo)) return null

  const quality = getPreferredQuality(currentMusicInfo.source)
  console.log(`[播放策略] [同源重取] 尝试清缓存后重新获取 (${currentMusicInfo.source}/${quality})`)

  try {
    await invalidateMusicUrl(currentMusicInfo, quality)
    const url = await getMusicUrl({
      musicInfo,
      quality,
      isRefresh: true,
      allowToggleSource: false,
      silent: true,
    })
    if (!url) return null

    const qualitySizes = currentMusicInfo.meta?._qualitys || {}
    const { valid, actualQuality, qualityConfidence } = await validateAudioUrl(
      url,
      quality,
      qualitySizes,
      undefined,
      { timeout: 5000, source: currentMusicInfo.source }
    )
    if (!valid) return null

    const effectiveQuality = syncConfirmedQuality(quality, actualQuality, qualityConfidence)
    console.log(`[播放策略] [同源重取] ✅ 成功，实际音质: ${effectiveQuality}`)
    return { url, index: -1, musicInfo, actualSource: null }
  } catch (e) {
    console.log(`[播放策略] [同源重取] 失败: ${(e as any)?.message || e}`)
    return null
  }
}

/**
 * 降低音质策略
 * 按 QUALITY_RANK 顺序从高到低尝试更低音质
 */
const tryLowerQuality = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    console.log('[播放策略] [降低音质] 非在线歌曲，跳过')
    return null
  }

  try {
    const preferredQuality = getPreferredQuality(currentMusicInfo.source)
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys ?? {}) as LX.Quality[]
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
      if (isShouldStop(currentMusicInfo)) {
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
        if (url && !triedUrls.has(url)) {
          const qualitySizes = currentMusicInfo.meta?._qualitys || {}
          const {
            valid: isValid,
            actualQuality,
            qualityConfidence,
          } = await validateAudioUrl(
            url,
            quality,
            qualitySizes,
            (msg) => console.log(`[URL验证] ${msg}`),
            { source: currentMusicInfo.source }
          )
          if (!isValid) {
            console.log(`[播放策略] [降低音质] ${quality} URL不可播放，跳过`)
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          const effectiveQuality = syncConfirmedQuality(quality, actualQuality, qualityConfidence)
          console.log(`[播放策略] [降低音质] 成功! 实际音质: ${effectiveQuality}`)
          setStatusText(`降级到 ${effectiveQuality} 成功`)
          return { url, index, musicInfo, actualSource: null }
        }
        if (url) {
          console.log(`[播放策略] [降低音质] ${quality} 返回已尝试URL，跳过`)
        }
      } catch (e: any) {
        if (e.message === requestMsg.tooManyRequests) {
          console.log(`[播放策略] [降低音质] ${quality} 被限流，等待 3 秒后尝试下一个`)
          setStatusText(`请求频率超限，等待重试...`)
          await new Promise((r) => setTimeout(r, 3000))
        } else {
          console.log(`[播放策略] [降低音质] ${quality} 失败，尝试下一个`)
        }
        continue
      }
    }
    console.log('[播放策略] [降低音质] 所有可降级音质均失败')
  } catch (e: any) {
    console.log('[播放策略] [降低音质] 异常:', e?.message)
  }
  return null
}

/**
 * 切换平台策略
 * 尝试从其他平台获取同一首歌的 URL
 */
const tryTogglePlatform = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    console.log('[播放策略] [切换平台] 非在线歌曲，跳过')
    return null
  }

  try {
    setStatusText('尝试切换平台...')
    // ⚠️ 这一行是必需的：下面 215/219 行都在用 otherSources，
    // 一旦缺失就是 ReferenceError（切换平台策略整体失效）。
    const otherSources = await getOtherSource(musicInfo)
    console.log(
      '[播放策略] [切换平台] 可用其他平台:',
      otherSources.map((s: any) => s.source)
    )
    const currentActualSource = playerState.playMusicInfo.actualSource
    const hasCurrentCandidate = otherSources.some(
      (candidate) => candidate.source === currentActualSource
    )
    let reachedCurrentSource = !hasCurrentCandidate
    for (const source of otherSources) {
      if (!reachedCurrentSource) {
        if (source.source === currentActualSource) reachedCurrentSource = true
        continue
      }
      if (isShouldStop(currentMusicInfo)) {
        console.log('[播放策略] [切换平台] 播放已停止或歌曲已切换，终止')
        return null
      }
      try {
        const requestedQuality = getPreferredQuality(source.source)
        setStatusText(`尝试切换平台 ${source.source}`)
        console.log(
          '[播放策略] [切换平台] >>> 正在尝试平台:',
          source.source,
          '| 歌曲:',
          source.name,
          '| 歌手:',
          source.singer
        )
        const url = await getMusicUrl({
          musicInfo: source,
          quality: requestedQuality,
          isRefresh,
          allowToggleSource: false,
        })
        if (url && !triedUrls.has(url)) {
          const qualitySizes = source.meta?._qualitys || {}
          const {
            valid: isValid,
            actualQuality,
            qualityConfidence,
          } = await validateAudioUrl(
            url,
            requestedQuality,
            qualitySizes,
            (msg) => console.log(`[URL验证] ${msg}`),
            { source: source.source }
          )
          if (!isValid) {
            console.log('[播放策略] [切换平台]', source.source, 'URL不可播放，跳过')
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          const effectiveQuality = syncConfirmedQuality(
            requestedQuality,
            actualQuality,
            qualityConfidence
          )
          console.log(
            '[播放策略] [切换平台] 成功! 平台:',
            source.source,
            '| 实际音质:',
            effectiveQuality
          )
          setStatusText(`切换到 ${source.source} 成功`)
          playerAction.setActualSource(source.source)
          console.log(`[播放策略] 设置 actualSource: ${source.source}`)
          // 播放器随后仍可能报告 PlaybackError；保留当前策略入口，
          // 下一轮由 actualSource 跳过当前候选并继续尝试后续平台。
          return { url, index: index - 1, musicInfo: source, actualSource: source.source }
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
  return null
}

/**
 * 切换音源策略
 * 尝试用户自定义的音源插件
 */
const tryToggleSource = async (
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    console.log('[播放策略] [切换音源] 非在线歌曲，跳过')
    return null
  }
  if (!settingState.setting['player.enableAutoToggleSource']) {
    console.log('[播放策略] [切换音源] 自动换音源已关闭，跳过')
    return null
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
        console.log(
          '[播放策略] [切换音源] >>> 正在尝试插件:',
          mInfo?.source,
          '| 歌曲:',
          mInfo?.name
        )
        setStatusText(`尝试切换音源 ${mInfo?.source || ''}`)
      },
    })
    if (!result.url) {
      console.log('[播放策略] [切换音源] 所有插件均失败，继续下一个策略')
      return null
    }
    if (triedUrls.has(result.url)) {
      console.log('[播放策略] [切换音源] 插件返回的URL已尝试过，跳过')
      return null
    }

    triedUrls.add(result.url)
    if (result.qualityDeclared && playerState.playQuality !== result.quality) {
      playerAction.setPlayQuality(result.quality)
    }
    console.log(
      '[播放策略] [切换音源] 成功! 插件:',
      result.musicInfo.source,
      '| 实际音质:',
      result.qualityDeclared ? result.quality : '未确认'
    )
    setStatusText('切换音源成功')
    playerAction.setActualSource(result.musicInfo.source)
    console.log(`[播放策略] 设置 actualSource: ${result.musicInfo.source}`)
    return {
      url: result.url,
      index,
      musicInfo: result.musicInfo,
      actualSource: result.musicInfo.source,
    }
  } catch (e: any) {
    console.log('[播放策略] [切换音源] 失败:', e?.message)
  }
  return null
}

/**
 * 网络连通性检测
 * 通过向可靠端点发 HEAD 请求，判断设备是否为完全断网状态。
 * - 请求成功 → 有网络，返回 false
 * - 请求立即失败（TypeError）→ 完全断网，返回 true
 * - 请求超时（AbortError）→ 弱网/不确定，保守返回 false（不走本地优先）
 */
const checkNetworkConnectivity = async (): Promise<boolean> => {
  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 3000)
    await fetch('https://connectivitycheck.gstatic.com/generate_204', {
      method: 'HEAD',
      signal: controller.signal,
    })
    clearTimeout(timeoutId)
    return false
  } catch (error: any) {
    if (
      error?.name === 'AbortError' ||
      error?.code === 20 ||
      (typeof error?.message === 'string' && error.message.includes('abort'))
    )
      return false
    return true
  }
}

/**
 * 检索当前歌曲的本地下载文件
 * 策略：
 * 1. 优先匹配下载任务列表中已完成且 songId 匹配的任务
 * 2. 若未匹配到，根据下载文件命名模板生成预期文件名，在下载目录中查找
 * 3. 读取 download.path 配置，即时生效，不缓存
 */
const findLocalDownloadedFile = async (currentMusicInfo: any): Promise<string | null> => {
  const getSongId = (info: any): string | null => {
    if (!info) return null
    if ('progress' in info) return info.metadata?.musicInfo?.id ?? null
    return info.id ?? null
  }
  const getSongName = (info: any): string => {
    if (!info) return ''
    if ('progress' in info) return info.metadata?.musicInfo?.name ?? ''
    return info.name ?? ''
  }
  const getSongSinger = (info: any): string => {
    if (!info) return ''
    if ('progress' in info) return info.metadata?.musicInfo?.singer ?? ''
    return info.singer ?? ''
  }

  const songId = getSongId(currentMusicInfo)
  const songName = getSongName(currentMusicInfo)
  const songSinger = getSongSinger(currentMusicInfo)

  // Method 1: 遍历下载任务列表，按 songId 精确匹配
  if (songId) {
    for (const task of downloadState.tasks) {
      if (task.status === 'completed' && task.musicInfo.id === songId) {
        try {
          if (await existsFile(task.filePath).catch(() => false)) {
            console.log('[本地文件] 通过下载任务匹配到本地文件:', task.filePath)
            return task.filePath
          }
        } catch {}
      }
    }
  }

  // Method 2: 按歌名+歌手在下载目录中查找
  if (!songName) return null

  const downloadDir =
    settingState.setting['download.path'] ||
    (await (async () => {
      const { default: RNFetchBlob } = await import('rn-fetch-blob')
      return RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'
    })())

  const fileNameTemplate = settingState.setting['download.fileName'] || '歌名 - 歌手'
  let expectedName = fileNameTemplate.replace('歌名', songName).replace('歌手', songSinger || '')
  expectedName = filterFileName(expectedName)

  for (const ext of ['mp3', 'flac', 'ogg', 'wav', 'aac', 'm4a']) {
    const filePath = `${downloadDir}/${expectedName}.${ext}`
    try {
      if (await existsFile(filePath)) {
        console.log('[本地文件] 通过命名模板匹配到本地文件:', filePath)
        return filePath
      }
    } catch {}
  }

  // Method 3: 遍历下载目录，模糊匹配文件名
  try {
    const entries = await readDir(downloadDir)
    const nameLower = songName.toLowerCase()
    const singerLower = songSinger.toLowerCase()
    for (const entry of entries) {
      const entryName = typeof entry === 'string' ? entry : entry.name
      if (!entryName) continue
      const fileLower = entryName.toLowerCase()
      const hasName = fileLower.includes(nameLower)
      const hasSinger = !singerLower || fileLower.includes(singerLower)
      if (hasName && hasSinger) {
        const fullPath = `${downloadDir}/${entryName}`
        try {
          const st = await stat(fullPath)
          if (st.isFile) {
            console.log('[本地文件] 通过目录模糊匹配到本地文件:', fullPath)
            return fullPath
          }
        } catch {}
      }
    }
  } catch {}
  return null
}

/**
 * 执行播放失败策略
 *
 * @param musicInfo - 当前歌曲信息
 * @param isRefresh - 是否刷新
 * @param error - 错误信息
 * @param triedUrls - 已尝试过的 URL 集合
 * @param startIndex - 策略起始索引
 * @returns 成功返回 { url, index }，失败返回 null
 */
export const executeFailureStrategy = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  isRefresh: boolean,
  error: any,
  triedUrls?: Set<string> | null,
  startIndex = 0,
  allowToggleSource?: boolean
): Promise<FailureStrategyResult | null> => {
  if (!triedUrls) triedUrls = new Set()
  const strategies = (settingState.setting['player.failureStrategy'] ?? []) as FailureStrategy[]
  const currentMusicInfo = 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo

  // Bilibili 源：播放失败直接播放下一首
  if (currentMusicInfo?.source === 'bilibili') {
    console.log('[播放策略] Bilibili 源，直接播放下一首')
    setStatusText('播放下一首...')
    void (await import('./player')).playNext(true)
    return null
  }

  const isOnline = isOnlineMusic(currentMusicInfo)

  // 硬编码前置：同源重取（清缓存 → 重新获取 → 校验）
  // 不受 enableFailureStrategy 门控，不在用户策略链里，用户无法删/重排
  const refreshResult = await tryRefreshSameSource(musicInfo, currentMusicInfo)
  if (refreshResult) return refreshResult

  // 断网检测：完全断网时跳过所有在线恢复策略，优先播放本地文件
  const isOffline = await checkNetworkConnectivity()
  if (isOffline) {
    const songId = 'progress' in musicInfo ? musicInfo.metadata?.musicInfo?.id : musicInfo.id
    // 已尝试过本地文件播放（文件损坏/格式异常），直接播下一首
    if (songId && locallyRetriedSongs.has(songId)) {
      console.log('[播放策略] 已尝试过本地文件播放（可能已损坏），播下一首')
      locallyRetriedSongs.delete(songId)
      setStatusText('本地文件播放失败')
      void (await import('./player')).playNext(true)
      return null
    }
    console.log('[播放策略] ====== 完全断网，进入本地优先分支 ======')
    // 提前设好状态，缩小 UI 音质徽标闪烁窗口
    setStatusText('正在播放本地文件')
    const localFile = await findLocalDownloadedFile(currentMusicInfo)
    if (localFile) {
      console.log('[播放策略] ✅ 找到本地文件，直接播放:', localFile)
      if (songId) locallyRetriedSongs.add(songId)
      // 离线本地播放不展示旧音质，清除 playQuality 使徽标退化为占位符 "Ciallo"
      ;(playerState as any).playQuality = ''
      global.state_event.playQualityChanged('' as any)
      // 从本地文件同步加载嵌入元数据（歌词 + 封面）
      try {
        const lyric = await readLyric(localFile)
        if (lyric) {
          const lyricInfo = await buildLyricInfo({ lyric, tlyric: '', rlyric: '', lxlyric: '' })
          setMusicInfo({
            lrc: lyricInfo.lyric,
            tlrc: lyricInfo.tlyric,
            lxlrc: lyricInfo.lxlyric,
            rlrc: lyricInfo.rlyric,
            rawlrc: lyricInfo.rawlrcInfo.lyric,
          })
          global.app_event.lyricUpdated()
          console.log('[本地文件] ✅ 已读取嵌入歌词')
        } else {
          console.log('[本地文件] 本地文件无嵌入歌词')
        }
      } catch (e) {
        console.log('[本地文件] 读取嵌入歌词失败:', (e as any)?.message || e)
      }
      try {
        const pic = await readPic(localFile)
        if (pic) {
          setMusicInfo({ pic })
          global.app_event.picUpdated()
          console.log('[本地文件] ✅ 已读取嵌入封面:', pic.substring(0, 80))
        }
      } catch (e) {
        console.log('[本地文件] 读取嵌入封面失败:', (e as any)?.message || e)
      }
      // 直接返回本地文件路径，外层 getMusicPlayUrl → setMusicUrl 会通过
      // setResource 正常播放本地文件，沿用现有播放器内核
      return { url: localFile, index: -1, musicInfo, actualSource: null }
    }
    console.log('[播放策略] ❌ 未找到本地文件，执行兜底播放下一首')
    setStatusText('未找到本地缓存文件')
    void (await import('./player')).playNext(true)
    return null
  }

  const 播放策略名称: Record<string, string> = {
    togglePlatform: '切换平台',
    lowerQuality: '降低音质',
    toggleSource: '切换音源',
    playNext: '播放下一首',
  }

  console.log('[播放策略] ====== 播放失败，开始执行失败策略 ======')
  console.log(
    '[播放策略] 原始设置值:',
    JSON.stringify(settingState.setting['player.failureStrategy'])
  )
  console.log(
    '[播放策略] 解析后策略队列:',
    strategies.map((s) => 播放策略名称[s] || s)
  )
  console.log(
    '[播放策略] 当前音质偏好:',
    getPreferredQuality((currentMusicInfo as LX.Music.MusicInfoOnline).source)
  )
  console.log(
    '[播放策略] 自动换音源:',
    settingState.setting['player.enableAutoToggleSource'] ? '开启' : '关闭',
    '| 最大尝试次数:',
    settingState.setting['player.toggleSourceMaxRetry']
  )
  console.log(
    '[播放策略] 歌曲:',
    (currentMusicInfo as any)?.name,
    '| 当前音源:',
    (currentMusicInfo as any)?.source,
    '| 是否在线:',
    isOnline ? '是' : '否'
  )
  console.log('[播放策略] 错误信息:', error?.message ?? error)

  for (let i = startIndex; i < strategies.length; i++) {
    const strategy = strategies[i]
    if (isShouldStop(currentMusicInfo)) {
      console.log('[播放策略] 播放已停止或歌曲已切换，终止策略执行')
      return null
    }

    console.log(
      `[播放策略] ---- 执行策略 ${i + 1}/${strategies.length}: ${播放策略名称[strategy] || strategy} ----`
    )

    let result: FailureStrategyResult | null = null

    switch (strategy) {
      case 'lowerQuality':
        result = await tryLowerQuality(musicInfo, currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'togglePlatform':
        if (allowToggleSource === false) {
          console.log('[播放策略] 切换平台被禁止（切音质模式），跳过')
          continue
        }
        result = await tryTogglePlatform(musicInfo, currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'toggleSource':
        if (allowToggleSource === false) {
          console.log('[播放策略] 切换音源被禁止（切音质模式），跳过')
          continue
        }
        result = await tryToggleSource(currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'playNext':
        if (allowToggleSource === false) {
          console.log('[播放策略] 播放下一首被禁止（切音质模式），跳过')
          continue
        }
        console.log('[播放策略] [播放下一首] 执行播放下一首')
        setStatusText('播放下一首...')
        void (await import('./player')).playNext(true)
        return null
    }

    if (result) return result
  }

  console.log('[播放策略] ====== 所有策略执行完毕，均未成功，返回 null ======')
  // 不再 throw：策略链本身已按配置穷尽（默认含「播放下一首」兜底，正常情况下走不到这里）。
  // 返回 null 让外层 .then 正常 resolve，避免 throw 冒泡进 .catch 导致整个策略链被重复执行一遍。
  return null
}
