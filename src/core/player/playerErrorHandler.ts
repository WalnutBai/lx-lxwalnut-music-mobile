import { setStatusText } from '@/core/player/playStatus'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import settingState from '@/store/setting/state'
import { getOtherSource, QUALITY_RANK, tryUserDefinedSourceToggle } from '@/core/music/utils'
import { getMusicUrl } from '@/core/music'
import { validateAudioUrl } from '@/core/music/urlValidator'
import { invalidateMusicUrl } from '@/utils/data'
import { requestMsg } from '@/utils/message'

export type FailureStrategy = 'togglePlatform' | 'lowerQuality' | 'toggleSource' | 'playNext'

const isOnlineMusic = (musicInfo: any): boolean => {
  return musicInfo && 'meta' in musicInfo && '_qualitys' in (musicInfo.meta ?? {})
}

const isShouldStop = (currentMusicInfo: any): boolean => {
  return global.lx.isPlayedStop || currentMusicInfo?.id != playerState.playMusicInfo.musicInfo?.id
}

/**
 * 同源重取：清当前音质缓存 → 重新获取 → 校验
 * 作为失败策略链的硬编码前置步骤，在所有用户配置策略之前执行
 */
const tryRefreshSameSource = async (
  musicInfo: LX.Music.MusicInfo | LX.Download.ListItem,
  currentMusicInfo: any
): Promise<{ url: string; index: number } | null> => {
  console.log(`[播放策略] [同源重取] 进入检查: isOnline=${isOnlineMusic(currentMusicInfo)}, source=${currentMusicInfo?.source}, hasQualitys=${!!currentMusicInfo?.meta?._qualitys}`)
  if (!isOnlineMusic(currentMusicInfo)) return null

  const quality = playerState.playQuality || settingState.setting['player.playQuality']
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

    const { valid } = await validateAudioUrl(url, quality, undefined, undefined, {
      timeout: 5000,
      source: currentMusicInfo.source,
    })
    if (!valid) return null

    console.log(`[播放策略] [同源重取] ✅ 成功`)
    return { url, index: -1 }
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
): Promise<{ url: string; index: number } | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    console.log('[播放策略] [降低音质] 非在线歌曲，跳过')
    return null
  }

  try {
    const preferredQuality = playerState.playQuality || settingState.setting['player.playQuality']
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
          const qualitySizes = (currentMusicInfo.meta as any)?._qualitys || {}
          const { valid: isValid } = await validateAudioUrl(url, quality, qualitySizes, (msg) => console.log(`[URL验证] ${msg}`), { source: currentMusicInfo.source })
          if (!isValid) {
            console.log(`[播放策略] [降低音质] ${quality} URL不可播放，跳过`)
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          console.log(`[播放策略] [降低音质] 成功! 降级到: ${quality}`)
          setStatusText(`降级到 ${quality} 成功`)
          return { url, index }
        }
        if (url) {
          console.log(`[播放策略] [降低音质] ${quality} 返回已尝试URL，跳过`)
        }
      } catch (e: any) {
        if (e.message === requestMsg.tooManyRequests) {
          console.log(`[播放策略] [降低音质] ${quality} 被限流，等待 3 秒后尝试下一个`)
          setStatusText(`请求频率超限，等待重试...`)
          await new Promise(r => setTimeout(r, 3000))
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
): Promise<{ url: string; index: number } | null> => {
  if (!isOnlineMusic(currentMusicInfo)) {
    console.log('[播放策略] [切换平台] 非在线歌曲，跳过')
    return null
  }

  try {
    setStatusText('尝试切换平台...')
    const otherSources = await getOtherSource(musicInfo)
    console.log('[播放策略] [切换平台] 可用其他平台:', otherSources.map((s: any) => s.source))
    for (const source of otherSources) {
      if (isShouldStop(currentMusicInfo)) {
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
        if (url && !triedUrls.has(url)) {
          const { valid: isValid } = await validateAudioUrl(url, undefined, undefined, (msg) => console.log(`[URL验证] ${msg}`))
          if (!isValid) {
            console.log('[播放策略] [切换平台]', source.source, 'URL不可播放，跳过')
            triedUrls.add(url)
            continue
          }
          triedUrls.add(url)
          console.log('[播放策略] [切换平台] 成功! 平台:', source.source)
          setStatusText(`切换到 ${source.source} 成功`)
          playerAction.setActualSource(source.source)
          console.log(`[播放策略] 设置 actualSource: ${source.source}`)
          return { url, index }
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
): Promise<{ url: string; index: number } | null> => {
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
        console.log('[播放策略] [切换音源] >>> 正在尝试插件:', mInfo?.source, '| 歌曲:', mInfo?.name)
        setStatusText(`尝试切换音源 ${mInfo?.source || ''}`)
      },
    })
      if (result.url) {
        if (triedUrls.has(result.url)) {
          console.log('[播放策略] [切换音源] 插件返回的URL已尝试过，跳过')
          return null
        }
        const resultSource = (result.musicInfo as any)?.source
        console.log('[播放策略] [切换音源] 插件返回URL，开始验证... 插件:', resultSource)
        const { valid: isValid } = await validateAudioUrl(
          result.url,
          undefined,
          undefined,
          (msg) => console.log(`[URL验证] ${msg}`)
        )
        if (!isValid) {
          console.log('[播放策略] [切换音源] 插件返回的URL不可播放，跳过')
          triedUrls.add(result.url)
          return null
        }
        triedUrls.add(result.url)
        console.log('[播放策略] [切换音源] 成功! 插件:', resultSource)
        setStatusText(`切换音源成功`)
        if (resultSource) {
          playerAction.setActualSource(resultSource)
          console.log(`[播放策略] 设置 actualSource: ${resultSource}`)
        }
        return { url: result.url, index }
      }
    console.log('[播放策略] [切换音源] 所有插件均失败，继续下一个策略')
  } catch (e: any) {
    console.log('[播放策略] [切换音源] 失败:', e?.message)
  }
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
): Promise<{ url: string; index: number } | null> => {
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
    if (isShouldStop(currentMusicInfo)) {
      console.log('[播放策略] 播放已停止或歌曲已切换，终止策略执行')
      return null
    }

    console.log(`[播放策略] ---- 执行策略 ${i + 1}/${strategies.length}: ${播放策略名称[strategy] || strategy} ----`)

    let result: { url: string; index: number } | null = null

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
