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
  // 真实/请求音质与置信度：getMusicPlayUrl 实际返回对象携带这些字段（取链成功/离线缓存命中时），
  // 但基础类型原本缺失，导致消费点（getResolvedUrl 等）访问时报 TS2339。补为 optional 以对齐运行时事实，向后兼容。
  requestedQuality?: LX.Quality
  actualQuality?: LX.Quality
  qualityConfidence?: 'confirmed' | 'suspected'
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
    console.log('PLAY_STRATEGY LOWER_QUALITY event=skipped reason=not_online_track')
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

    console.log('PLAY_STRATEGY LOWER_QUALITY event=start current=', preferredQuality, '| downgradable=', lowerQualities)

    for (const quality of lowerQualities) {
      if (isShouldStop(currentMusicInfo)) {
        console.log('PLAY_STRATEGY LOWER_QUALITY event=aborted reason=playback_stopped')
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
            (msg) => console.log(`URL_VALIDATE ${msg}`),
            { source: currentMusicInfo.source }
          )
          if (!isValid) {
            console.log(`PLAY_STRATEGY LOWER_QUALITY event=url_unplayable quality=${quality} action=skip`)
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          const effectiveQuality = syncConfirmedQuality(quality, actualQuality, qualityConfidence)
          console.log(`PLAY_STRATEGY LOWER_QUALITY event=succeeded effective_quality=${effectiveQuality}`)
          setStatusText(`降级到 ${effectiveQuality} 成功`)
          return { url, index, musicInfo, actualSource: null }
        }
        if (url) {
          console.log(`PLAY_STRATEGY LOWER_QUALITY event=duplicate_url quality=${quality} action=skip`)
        }
      } catch (e: any) {
        if (e.message === requestMsg.tooManyRequests) {
          console.log(`PLAY_STRATEGY LOWER_QUALITY event=rate_limited quality=${quality} action=wait_3s_next`)
          setStatusText(`请求频率超限，等待重试...`)
          await new Promise((r) => setTimeout(r, 3000))
        } else {
          console.log(`PLAY_STRATEGY LOWER_QUALITY event=failed quality=${quality} action=next`)
        }
        continue
      }
    }
    console.log('PLAY_STRATEGY LOWER_QUALITY event=all_candidates_failed')
  } catch (e: any) {
    console.log('PLAY_STRATEGY LOWER_QUALITY event=exception error=', e?.message)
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
    console.log('PLAY_STRATEGY SWITCH_PLATFORM event=skipped reason=not_online_track')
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
        console.log('PLAY_STRATEGY SWITCH_PLATFORM event=aborted reason=playback_stopped_or_track_changed')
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
            (msg) => console.log(`URL_VALIDATE ${msg}`),
            { source: source.source }
          )
          if (!isValid) {
            console.log('PLAY_STRATEGY SWITCH_PLATFORM event=url_unplayable platform=', source.source, 'action=skip')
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
          console.log(`PLAY_STRATEGY event=set_actual_source platform=${source.source}`)
          // 播放器随后仍可能报告 PlaybackError；保留当前策略入口，
          // 下一轮由 actualSource 跳过当前候选并继续尝试后续平台。
          return { url, index: index - 1, musicInfo: source, actualSource: source.source }
        }
        if (url) {
          console.log('PLAY_STRATEGY SWITCH_PLATFORM event=duplicate_url platform=', source.source, 'action=skip')
        }
      } catch (e: any) {
        console.log('PLAY_STRATEGY SWITCH_PLATFORM event=failed platform=', source.source, 'error=', e?.message)
      }
    }
    console.log('PLAY_STRATEGY SWITCH_PLATFORM event=all_platforms_failed action=next_strategy')
  } catch (e: any) {
    console.log('PLAY_STRATEGY SWITCH_PLATFORM event=exception error=', e?.message)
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
    console.log('PLAY_STRATEGY SWITCH_SOURCE event=skipped reason=not_online_track')
    return null
  }
  if (!settingState.setting['player.enableAutoToggleSource']) {
    console.log('PLAY_STRATEGY SWITCH_SOURCE event=skipped reason=auto_switch_source_disabled')
    return null
  }

  try {
    setStatusText('尝试切换音源...')
    const maxRetry = settingState.setting['player.toggleSourceMaxRetry'] ?? 5
    console.log('PLAY_STRATEGY SWITCH_SOURCE event=start max_attempts=', maxRetry)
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
      console.log('PLAY_STRATEGY SWITCH_SOURCE event=all_sources_failed action=next_strategy')
      return null
    }
    if (triedUrls.has(result.url)) {
      console.log('PLAY_STRATEGY SWITCH_SOURCE event=duplicate_url action=skip')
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
    console.log(`PLAY_STRATEGY event=set_actual_source source=${result.musicInfo.source}`)
    return {
      url: result.url,
      index,
      musicInfo: result.musicInfo,
      actualSource: result.musicInfo.source,
    }
  } catch (e: any) {
    console.log('PLAY_STRATEGY SWITCH_SOURCE event=exception error=', e?.message)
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
            console.log('LOCAL_FILE event=matched_by_download_task path=', task.filePath)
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
        console.log('LOCAL_FILE event=matched_by_name_template path=', filePath)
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
            console.log('LOCAL_FILE event=matched_by_directory path=', fullPath)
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

  // 过期链防护：快速连点下一首会堆起多条取链，旧链的超时/失败不得触发策略，
  // 否则「播放下一首/切换平台」会把用户刚切上的新歌顶掉。
  if (!isRefresh && currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) {
    console.log('PLAY_STRATEGY event=aborted reason=track_changed_strategy_stale')
    return null
  }

  // Bilibili 源：播放失败直接播放下一首
  if (currentMusicInfo?.source === 'bilibili') {
    console.log('PLAY_STRATEGY event=skip_strategy source=bilibili action=play_next')
    setStatusText('播放下一首...')
    void (await import('./player')).playNext(true)
    return null
  }

  const isOnline = isOnlineMusic(currentMusicInfo)

  // 断网检测：完全断网时跳过所有在线恢复策略，优先播放本地文件
  const isOffline = await checkNetworkConnectivity()
  if (isOffline) {
    const songId = 'progress' in musicInfo ? musicInfo.metadata?.musicInfo?.id : musicInfo.id
    // 已尝试过本地文件播放（文件损坏/格式异常），直接播下一首
    if (songId && locallyRetriedSongs.has(songId)) {
      console.log('PLAY_STRATEGY event=local_file_already_tried action=play_next')
      locallyRetriedSongs.delete(songId)
      setStatusText('本地文件播放失败')
      void (await import('./player')).playNext(true)
      return null
    }
    console.log('PLAY_STRATEGY event=branch_entered branch=offline_local_first')
    // 提前设好状态，缩小 UI 音质徽标闪烁窗口
    setStatusText('正在播放本地文件')
    const localFile = await findLocalDownloadedFile(currentMusicInfo)
    if (localFile) {
      console.log('PLAY_STRATEGY event=local_file_found action=play_direct path=', localFile)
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
          console.log('LOCAL_FILE event=embedded_lyric_loaded')
        } else {
          console.log('LOCAL_FILE event=embedded_lyric_missing')
        }
      } catch (e) {
        console.log('LOCAL_FILE event=embedded_lyric_read_failed error=', (e as any)?.message || e)
      }
      try {
        const pic = await readPic(localFile)
        if (pic) {
          setMusicInfo({ pic })
          global.app_event.picUpdated()
          console.log('LOCAL_FILE event=embedded_cover_loaded data=', pic.substring(0, 80))
        }
      } catch (e) {
        console.log('LOCAL_FILE event=embedded_cover_read_failed error=', (e as any)?.message || e)
      }
      // 直接返回本地文件路径，外层 getMusicPlayUrl → setMusicUrl 会通过
      // setResource 正常播放本地文件，沿用现有播放器内核
      return { url: localFile, index: -1, musicInfo, actualSource: null }
    }
    console.log('PLAY_STRATEGY event=local_file_not_found action=play_next')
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

  console.log('PLAY_STRATEGY event=branch_entered branch=failure_strategy')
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
  console.log('PLAY_STRATEGY event=failure_detail error=', error?.message ?? error)

  for (let i = startIndex; i < strategies.length; i++) {
    const strategy = strategies[i]
    if (isShouldStop(currentMusicInfo)) {
      console.log('PLAY_STRATEGY event=aborted reason=playback_stopped_or_track_changed')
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
          console.log('PLAY_STRATEGY event=blocked strategy=switch_platform reason=quality_switch_mode')
          continue
        }
        result = await tryTogglePlatform(musicInfo, currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'toggleSource':
        if (allowToggleSource === false) {
          console.log('PLAY_STRATEGY event=blocked strategy=switch_source reason=quality_switch_mode')
          continue
        }
        result = await tryToggleSource(currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'playNext':
        if (allowToggleSource === false) {
          console.log('PLAY_STRATEGY event=blocked strategy=play_next reason=quality_switch_mode')
          continue
        }
        console.log('PLAY_STRATEGY PLAY_NEXT event=execute')
        setStatusText('播放下一首...')
        void (await import('./player')).playNext(true)
        return null
    }

    if (result) return result
  }

  console.log('PLAY_STRATEGY event=branch_finished result=all_failed return=null')
  // 不再 throw：策略链本身已按配置穷尽（默认含「播放下一首」兜底，正常情况下走不到这里）。
  // 返回 null 让外层 .then 正常 resolve，避免 throw 冒泡进 .catch 导致整个策略链被重复执行一遍。
  return null
}
