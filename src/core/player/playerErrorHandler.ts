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
  isWyCloudMusic,
  getAvailableQualityKeys,
} from '@/core/music/utils'
import { getMusicUrl } from '@/core/music'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { requestMsg } from '@/utils/message'
import { existsFile, readDir, stat } from '@/utils/fs'
import { filterFileName } from '@/utils'
import { readLyric, readPic } from '@/utils/localMediaMetadata'
import { setMusicInfo } from '@/core/player/playInfo'
import { guardFailedSkip } from './failureGuard'

export type FailureStrategy = 'togglePlatform' | 'lowerQuality' | 'toggleSource' | 'playNext'

export type FailureStrategyResult = {
  url: string
  index: number
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem
  actualSource: string | null
  requestedQuality?: LX.Quality
  actualQuality?: LX.Quality
  qualityConfidence?: 'confirmed' | 'suspected'
}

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

const tryLowerQuality = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    return null
  }

  try {
    const preferredQuality = getPreferredQuality(currentMusicInfo.source)
    const availableQualities = getAvailableQualityKeys(currentMusicInfo)
    const sortedQualities = availableQualities
      .filter((q) => QUALITY_RANK.includes(q))
      .sort((a, b) => QUALITY_RANK.indexOf(a) - QUALITY_RANK.indexOf(b))
    const preferredIndex = QUALITY_RANK.indexOf(preferredQuality)
    const lowerQualities = sortedQualities.filter((q) => {
      const idx = QUALITY_RANK.indexOf(q)
      return preferredIndex >= 0 ? idx > preferredIndex : true
    })

    console.log(
      'PLAY_STRATEGY LOWER_QUALITY event=start current=',
      preferredQuality,
      '| downgradable=',
      lowerQualities
    )

    for (const quality of lowerQualities) {
      if (isShouldStop(currentMusicInfo)) {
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
            console.log(
              `PLAY_STRATEGY LOWER_QUALITY event=url_unplayable quality=${quality} action=skip`
            )
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          const effectiveQuality = syncConfirmedQuality(quality, actualQuality, qualityConfidence)
          console.log(
            `PLAY_STRATEGY LOWER_QUALITY event=succeeded effective_quality=${effectiveQuality}`
          )
          setStatusText(`降级到 ${effectiveQuality} 成功`)
          return { url, index, musicInfo, actualSource: null }
        }
        if (url) {
          console.log(
            `PLAY_STRATEGY LOWER_QUALITY event=duplicate_url quality=${quality} action=skip`
          )
        }
      } catch (e: any) {
        if (e.message === requestMsg.tooManyRequests) {
          console.log(
            `PLAY_STRATEGY LOWER_QUALITY event=rate_limited quality=${quality} action=wait_3s_next`
          )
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

const tryTogglePlatform = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    return null
  }

  try {
    setStatusText('尝试切换平台...')
    const otherSources = await getOtherSource(musicInfo)
    console.log(
      '[PLAYER][quality_strategy] switch_platform available_sources=',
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
        console.log(
          'PLAY_STRATEGY SWITCH_PLATFORM event=aborted reason=playback_stopped_or_track_changed'
        )
        return null
      }
      try {
        const requestedQuality = getPreferredQuality(source.source)
        setStatusText(`尝试切换平台 ${source.source}`)
        console.log(
          '[PLAYER][quality_strategy] switch_platform trying source=',
          source.source,
          '| name=',
          source.name,
          '| singer=',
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
            console.log(
              'PLAY_STRATEGY SWITCH_PLATFORM event=url_unplayable platform=',
              source.source,
              'action=skip'
            )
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
            '[PLAYER][quality_strategy] switch_platform success source=',
            source.source,
            '| actual_quality=',
            effectiveQuality
          )
          setStatusText(`切换到 ${source.source} 成功`)
          playerAction.setActualSource(source.source)
          return { url, index: index - 1, musicInfo: source, actualSource: source.source }
        }
        if (url) {
          console.log(
            'PLAY_STRATEGY SWITCH_PLATFORM event=duplicate_url platform=',
            source.source,
            'action=skip'
          )
        }
      } catch (e: any) {
        console.log(
          'PLAY_STRATEGY SWITCH_PLATFORM event=failed platform=',
          source.source,
          'error=',
          e?.message
        )
      }
    }
    console.log('PLAY_STRATEGY SWITCH_PLATFORM event=all_platforms_failed action=next_strategy')
  } catch (e: any) {
    console.log('PLAY_STRATEGY SWITCH_PLATFORM event=exception error=', e?.message)
  }
  return null
}

const tryToggleSource = async (
  currentMusicInfo: any,
  isRefresh: boolean,
  triedUrls: Set<string>,
  index: number
): Promise<FailureStrategyResult | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    return null
  }
  if (!settingState.setting['player.enableAutoToggleSource']) {
    return null
  }

  try {
    setStatusText('尝试切换音源...')
    const maxRetry = Math.min(settingState.setting['player.toggleSourceMaxRetry'] || 5, 5)
    console.log('PLAY_STRATEGY SWITCH_SOURCE event=start max_attempts=', maxRetry)
    const result = await tryUserDefinedSourceToggle({
      musicInfo: currentMusicInfo as LX.Music.MusicInfoOnline,
      isRefresh,
      maxRetry,
      onToggleSource: (mInfo) => {
        if (currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) return
        console.log(
          '[PLAYER][quality_strategy] switch_source trying plugin=',
          mInfo?.source,
          '| name=',
          mInfo?.name
        )
        setStatusText(`尝试切换音源 ${mInfo?.source || ''}`)
      },
    })
    if (!result.url) {
      return null
    }
    if (triedUrls.has(result.url)) {
      return null
    }

    triedUrls.add(result.url)
    if (result.qualityDeclared && playerState.playQuality !== result.quality) {
      playerAction.setPlayQuality(result.quality)
    }
    console.log(
      '[PLAYER][quality_strategy] switch_source success plugin=',
      result.musicInfo.source,
      '| actual_quality=',
      result.qualityDeclared ? result.quality : 'unknown'
    )
    setStatusText('切换音源成功')
    playerAction.setActualSource(result.musicInfo.source)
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

  if (songId) {
    for (const task of downloadState.tasks) {
      if (task.status === 'completed' && task.musicInfo.id === songId) {
        try {
          if (await existsFile(task.filePath).catch(() => false)) {
            return task.filePath
          }
        } catch {}
      }
    }
  }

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
        return filePath
      }
    } catch {}
  }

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
            return fullPath
          }
        } catch {}
      }
    }
  } catch {}
  return null
}

const skipToNextOnFailure = async (songId?: string) => {
  if (await guardFailedSkip(songId)) {
    setStatusText(global.i18n.t('player__error'))
    return
  }
  void (await import('./player')).playNext(true)
}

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

  if (!isRefresh && currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id) {
    return null
  }

  if (currentMusicInfo?.source === 'bilibili') {
    setStatusText('播放下一首...')
    await skipToNextOnFailure(currentMusicInfo?.id)
    return null
  }

  const isOnline = isOnlineMusic(currentMusicInfo)

  const isOffline = await checkNetworkConnectivity()
  if (isOffline) {
    const songId = 'progress' in musicInfo ? musicInfo.metadata?.musicInfo?.id : musicInfo.id
    if (songId && locallyRetriedSongs.has(songId)) {
      locallyRetriedSongs.delete(songId)
      setStatusText('本地文件播放失败')
      await skipToNextOnFailure(songId ?? undefined)
      return null
    }
    setStatusText('正在播放本地文件')
    const localFile = await findLocalDownloadedFile(currentMusicInfo)
    if (localFile) {
      if (songId) locallyRetriedSongs.add(songId)
      ;(playerState as any).playQuality = ''
      global.state_event.playQualityChanged('' as any)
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
      return { url: localFile, index: -1, musicInfo, actualSource: null }
    }
    setStatusText('未找到本地缓存文件')
    await skipToNextOnFailure(songId ?? undefined)
    return null
  }

  const strategyNames: Record<string, string> = {
    togglePlatform: 'switch_platform',
    lowerQuality: 'lower_quality',
    toggleSource: 'switch_source',
    playNext: 'play_next',
  }

  console.log(
    '[PLAYER][quality_strategy] raw_setting=',
    JSON.stringify(settingState.setting['player.failureStrategy'])
  )
  console.log(
    '[PLAYER][quality_strategy] strategy_queue=',
    strategies.map((s) => strategyNames[s] || s)
  )
  console.log(
    '[PLAYER][quality_strategy] preferred_quality=',
    getPreferredQuality((currentMusicInfo as LX.Music.MusicInfoOnline).source)
  )
  console.log(
    '[PLAYER][quality_strategy] auto_toggle_source=',
    settingState.setting['player.enableAutoToggleSource'] ? 'on' : 'off',
    '| max_attempts=',
    settingState.setting['player.toggleSourceMaxRetry']
  )
  console.log(
    '[PLAYER][quality_strategy] song=',
    (currentMusicInfo as any)?.name,
    '| source=',
    (currentMusicInfo as any)?.source,
    '| online=',
    isOnline ? 'yes' : 'no'
  )
  console.log('PLAY_STRATEGY event=failure_detail error=', error?.message ?? error)

  for (let i = startIndex; i < strategies.length; i++) {
    const strategy = strategies[i]
    if (isShouldStop(currentMusicInfo)) {
      return null
    }

    // A cloud-drive track has only one valid source; switching would replace it with an online match.
    if (isWyCloudMusic(currentMusicInfo) && strategy !== 'playNext') {
      console.log(
        `WY_CLOUD event=strategy_blocked song="${currentMusicInfo?.name}" id=${currentMusicInfo?.id} strategy=${strategy} reason=wy_cloud_track`
      )
      continue
    }

    console.log(
      `[PLAYER][quality_strategy] ---- run_strategy ${i + 1}/${strategies.length}: ${strategyNames[strategy] || strategy} ----`
    )

    let result: FailureStrategyResult | null = null

    switch (strategy) {
      case 'lowerQuality':
        result = await tryLowerQuality(musicInfo, currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'togglePlatform':
        if (allowToggleSource === false) {
          console.log(
            'PLAY_STRATEGY event=blocked strategy=switch_platform reason=quality_switch_mode'
          )
          continue
        }
        result = await tryTogglePlatform(musicInfo, currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'toggleSource':
        if (allowToggleSource === false) {
          console.log(
            'PLAY_STRATEGY event=blocked strategy=switch_source reason=quality_switch_mode'
          )
          continue
        }
        result = await tryToggleSource(currentMusicInfo, isRefresh, triedUrls, i)
        break
      case 'playNext':
        if (allowToggleSource === false) {
          continue
        }
        setStatusText('播放下一首...')
        await skipToNextOnFailure((currentMusicInfo as any)?.id)
        return null
    }

    if (result) return result
  }

  return null
}
