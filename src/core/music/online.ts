import {
  saveLyric,
  saveMusicUrl,
  invalidateMusicUrl,
  clearMusicUrl,
  getMusicUrl as getStoreMusicUrl,
  storageDataPrefix,
} from '@/utils/data'
import { validateAudioUrl } from './urlValidator'
import { getMusicUrlIdentityError } from './urlIdentity'
import { updateListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
// import wySdk from '@/utils/musicSdk/wy'  // [已注释] 仅网易CK兜底逻辑使用，该逻辑已整体禁用
import {
  buildLyricInfo,
  getPlayQuality,
  getPreferredQuality,
  handleGetOnlineLyricInfo,
  handleGetOnlineMusicUrl,
  handleGetOnlinePicUrl,
  getCachedLyricInfo,
  QUALITY_RANK,
} from './utils'
import { toast } from '@/utils/tools.ts'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/wy/musicDetail.js'
import { fetchAndApplyTxDetailedQuality } from '@/utils/musicSdk/tx/musicDetail.js'
import { fetchAndApplyKgDetailedQuality } from '@/utils/musicSdk/kg/musicDetail.js'

/* export const setMusicUrl = ({ musicInfo, type, url }: {
  musicInfo: LX.Music.MusicInfo
  type: LX.Quality
  url: string
}) => {
  saveMusicUrl(musicInfo, type, url)
}

export const setPic = (datas: {
  listId: string
  musicInfo: LX.Music.MusicInfo
  url: string
}) => {
  datas.musicInfo.img = datas.url
  updateMusicInfo({
    listId: datas.listId,
    id: datas.musicInfo.songmid,
    data: { img: datas.url },
    musicInfo: datas.musicInfo,
  })
}
 */

export const getMusicUrl = async ({
  musicInfo,
  quality,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
  silent = false,
  isPreload = false,
}: {
  musicInfo: LX.Music.MusicInfoOnline
  quality?: LX.Quality
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  silent?: boolean
  isPreload?: boolean
}): Promise<string> => {
  // if (!musicInfo._types[type]) {
  //   if (!(musicInfo.source == 'kw' && type == '128k')) throw new Error('该歌曲没有可播放的音频')

  //   // return Promise.reject(new Error('该歌曲没有可播放的音频'))
  // }

  let currentMusicInfo = musicInfo
  const preferredQuality = quality ?? getPreferredQuality(currentMusicInfo.source)

  // 已移除每次切歌都 stringify 整条歌曲元数据的大 JSON 日志：数 KB 的字符串拼接
  // 在快速连切时会叠加占用 JS 线程，且违反日志规范（正常情况不显示）。

  // 兼容旧格式（flat types/_types 挂根级而非 meta 下，如 getListDetail 返回的数据）
  if (!currentMusicInfo.meta) {
    currentMusicInfo.meta = {} as LX.Music.MusicInfoOnline['meta']
  }
  const oldMeta = currentMusicInfo as any
  if (!currentMusicInfo.meta._qualitys && oldMeta._types) {
    currentMusicInfo.meta._qualitys = oldMeta._types
    currentMusicInfo.meta.qualitys = oldMeta.types
  }
  if (!currentMusicInfo.meta.strMediaMid && oldMeta.strMediaMid) {
    currentMusicInfo.meta.strMediaMid = oldMeta.strMediaMid
  }
  if (!currentMusicInfo.meta.songId && oldMeta.songId) {
    currentMusicInfo.meta.songId = oldMeta.songId
  }
  if (!currentMusicInfo.meta.albumId && oldMeta.albumId) {
    currentMusicInfo.meta.albumId = oldMeta.albumId
  }
  if (!currentMusicInfo.meta.albumName && oldMeta.albumName) {
    currentMusicInfo.meta.albumName = oldMeta.albumName
  }

  const isWySource = currentMusicInfo.source === 'wy'
  const hasFullDetails = currentMusicInfo.meta?._full

  if (isWySource && !hasFullDetails) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys)
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  if (currentMusicInfo.source === 'tx' && !currentMusicInfo.meta?._full) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys || {})
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyTxDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyTxDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  if (currentMusicInfo.source === 'kg' && !currentMusicInfo.meta?._full) {
    const availableQualities = Object.keys(currentMusicInfo.meta._qualitys || {})
    const preferredQualityIndex = QUALITY_RANK.indexOf(preferredQuality)
    let maxAvailableQualityIndex = Number.MAX_VALUE
    for (const q of availableQualities) {
      const qi = QUALITY_RANK.indexOf(q)
      if (qi >= 0 && qi < maxAvailableQualityIndex) maxAvailableQualityIndex = qi
    }

    if (maxAvailableQualityIndex === Number.MAX_VALUE) {
      maxAvailableQualityIndex = 0
    }

    if (preferredQualityIndex < maxAvailableQualityIndex) {
      const detailed = await fetchAndApplyKgDetailedQuality(currentMusicInfo, 0, silent)
      if (detailed && detailed.meta._full) {
        currentMusicInfo = detailed
      }
    } else {
      void fetchAndApplyKgDetailedQuality(currentMusicInfo, 0, silent)
    }
  }

  const targetQuality = getPlayQuality(preferredQuality, currentMusicInfo, silent)

  const enableCacheValidation = settingState.setting['player.enableCacheValidation']

  const shouldSaveCache = enableCacheValidation

  const saveUrl = (musicInfo: LX.Music.MusicInfo, quality: LX.Quality, url: string) => {
    if (shouldSaveCache) {
      void saveMusicUrl(musicInfo, quality, url)
    }
  }

  // 如果是刷新请求且缓存开启，先清空上次失败的缓存
  if (isRefresh && enableCacheValidation) {
    await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  // 开启状态：如果本地已有可用的缓存，先探活再使用
  if (!isRefresh && enableCacheValidation) {
    let cachedUrl = await getStoreMusicUrl(currentMusicInfo, targetQuality)
    if (cachedUrl) {
      // [调试] 注入假URL：将缓存URL替换为必定失效的假地址，模拟过期
      if (settingState.setting['player.debugInjectFakeUrl']) {
        cachedUrl = 'http://127.0.0.1:1/expired_url_simulated'
        if (!silent) console.log(`URL_CACHE event=debug_fake_url_injected purpose=simulate_expired`)
      }
      if (!silent) console.log(`URL_CACHE event=cache_hit action=probing quality=${targetQuality} url=${cachedUrl}`)
      // 轻量探活：验证缓存 URL 是否仍然有效
      // 网络异常时保守保留缓存（catch → return cachedUrl），仅"明确失效"才清缓存当 miss
      try {
        const probeResult = await validateAudioUrl(cachedUrl, targetQuality, undefined, undefined, {
          timeout: 3000,
          source: currentMusicInfo.source,
        })
        // [调试] 三态覆盖：none=正常 / force-expire=强制失效 / force-valid=强制通过(模拟假200)
        const debugMode = settingState.setting['player.debugCacheMode']
        let isValid: boolean
        let debugTag = ''
        if (debugMode === 'force-expire') {
          isValid = false
          debugTag = ' [调试强制过期]'
        } else if (debugMode === 'force-valid') {
          isValid = true
          debugTag = ' [调试模拟假200]'
        } else {
          isValid = probeResult.valid
        }
        if (isValid) {
          if (!silent)
            console.log(`URL_CACHE event=probe_valid action=use_cache debug_tag=${debugTag} quality=${targetQuality} url=${cachedUrl}`)
          return cachedUrl
        }
        if (!silent)
          console.log(
            `URL_CACHE event=probe_invalid action=invalidate_and_refetch http_status=${probeResult.httpStatus} debug_tag=${debugTag}`
          )
        // ⚠️ 清缓存必须单独兜异常：外层那个 catch 是给「探活请求本身出错」兜底的，
        // 它会把异常保守解释成「网络不通」并 `return cachedUrl`。若把写盘失败也丢进去，
        // 就会把这条已确认失效的 URL 当可用返回（且 `invalidateMusicUrl` 现已 await，真会抛）。
        try {
          await invalidateMusicUrl(currentMusicInfo, targetQuality)
        } catch (e) {
          if (!silent) console.log(`URL_CACHE event=invalidate_failed error=${(e as any)?.message || e}`)
        }
        // 不 return，落空继续向下走正常请求逻辑 → 同 targetQuality / 同平台重新请求
      } catch (e) {
        // 探活本身网络出错（如断网），保守保留缓存，避免断网时丢掉可用缓存
        if (!silent)
          console.log(`URL_CACHE event=probe_error action=keep_cache error=${(e as any)?.message || e} url=${cachedUrl}`)
        return cachedUrl
      }
    } else {
      if (!silent) console.log(`URL_CACHE event=cache_miss action=request_api quality=${targetQuality}`)
    }
  } else if (!isRefresh && !enableCacheValidation) {
    if (!silent) console.log(`URL_CACHE event=cache_disabled action=request_api quality=${targetQuality}`)
  }

  // 永远优先走自定义源（与 QQ/酷狗一致）。CK 直连兜底已整体禁用，自定义源失败即抛错。
  try {
    const result = await handleGetOnlineMusicUrl({
      musicInfo: currentMusicInfo,
      quality: targetQuality,
      onToggleSource,
      isRefresh,
      allowToggleSource,
      silent,
    })
    const resultMusicInfo = result.musicInfo ?? currentMusicInfo
    const identityError = getMusicUrlIdentityError(
      resultMusicInfo.source,
      resultMusicInfo.meta?.copyrightId,
      result.url
    )
    if (identityError) throw new Error(identityError)
    const declaredQuality = result.qualityDeclared ? result.quality : undefined
    if (!isPreload && resultMusicInfo.source === 'qs') {
      const effectiveQuality =
        result.qualityDeclared && QUALITY_RANK.includes(result.quality)
          ? result.quality
          : targetQuality
      if (playerState.playQuality !== effectiveQuality) {
        if (result.qualityDeclared) {
          console.log(`QS_QUALITY_CONFIRM from=${playerState.playQuality} to=${effectiveQuality}`)
        } else {
          console.log(`QS_QUALITY_FALLBACK reason=quality_not_declared use=${effectiveQuality}`)
        }
        playerAction.setPlayQuality(effectiveQuality)
      }
    }
    if (result.musicInfo && result.musicInfo.source !== currentMusicInfo.source) {
      if (!isPreload) {
        playerAction.setActualSource(result.musicInfo.source)
      }
      if (!silent)
        console.log(
          `[API获取] 换源成功: ${currentMusicInfo.source} -> ${result.musicInfo.source} | URL: ${result.url}`
        )
      if (result.qualityDeclared) saveUrl(result.musicInfo, result.quality, result.url)
    } else {
      if (result.qualityDeclared) {
        if (!silent)
          console.log(`URL_CACHE event=save declared=true quality=${result.quality} url=${result.url}`)
        saveUrl(currentMusicInfo, result.quality, result.url)
      } else if (shouldSaveCache) {
        if (!silent)
          console.log(`URL_CACHE event=save declared=false fallback_quality=${targetQuality} url=${result.url}`)
        saveUrl(currentMusicInfo, targetQuality, result.url)
      } else {
        if (!silent) console.log(`URL_CACHE event=save_skipped reason=cache_disabled url=${result.url}`)
      }
    }
    if (!silent)
      console.log(
        `[API获取] ✅ 成功 | 声明: ${declaredQuality ?? '未声明'} | 请求: ${targetQuality} | 平台: ${currentMusicInfo.source} | URL: ${result.url}`
      )
    return result.url
  } catch (apiError) {
    if (!silent) console.log(`ONLINE_URL event=plugin_failed error=${(apiError as any)?.message || apiError}`)
    if (enableCacheValidation) await invalidateMusicUrl(currentMusicInfo, targetQuality)
  }

  // [已注释] 网易 Cookie 直连兜底逻辑：CK 全部为 bug、完全不可用，整体禁用。
  // 原逻辑：自定义API失败时，若配置了 common.wy_cookie，则走 wySdk.cookie.getMusicUrl 直连用户CK；
  // 非会员 CK 在播放 VIP 歌曲时会被 api-cookie.js 拒绝而报错。现统一仅靠自定义API，失败即抛错。
  // if (musicInfo.source == 'wy' && settingState.setting['common.wy_cookie']) {
  //   try {
  //     if (!silent) console.log('[online.ts] 插件失败，尝试 Cookie 直连');
  //     const { url } = await wySdk.cookie.getMusicUrl(currentMusicInfo, targetQuality).promise;
  //     if (url) {
  //       if (!isPreload) {
  //         const { default: playerAction } = await import('@/store/player/action')
  //         playerAction.setPlayQuality(targetQuality)
  //       }
  //       saveUrl(currentMusicInfo, targetQuality, url);
  //       if (currentMusicInfo.id !== musicInfo.id) saveUrl(musicInfo, targetQuality, url);
  //       if (!silent) console.log(`[API获取] ✅ Cookie兜底成功 (音质: ${targetQuality})`)
  //       if (!silent) console.log(`[API来源] URL: ${url}`)
  //       return url;
  //     }
  //   } catch (error) {
  //     if (!silent) console.log('[online.ts] Cookie兜底也失败', error);
  //   }
  // }

  throw new Error('所有获取播放链接的方式均失败')
}

export const getPicUrl = async ({
  musicInfo,
  listId,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoOnline
  listId?: string | null
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  if (musicInfo.meta.picUrl && !isRefresh) return musicInfo.meta.picUrl
  return handleGetOnlinePicUrl({ musicInfo, onToggleSource, isRefresh, allowToggleSource }).then(
    ({ url, musicInfo: targetMusicInfo, isFromCache }) => {
      // picRequest = null
      if (listId) {
        musicInfo.meta.picUrl = url
        void updateListMusics([{ id: listId, musicInfo }])
      }
      // savePic({ musicInfo, url, listId })
      return url
    }
  )
}
export const getLyricInfo = async ({
  musicInfo,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoOnline
  isRefresh: boolean
  allowToggleSource?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  let cachedLyricInfo: LX.Music.LyricInfo | null = null
  if (!isRefresh) {
    cachedLyricInfo = await getCachedLyricInfo(musicInfo)
    if (cachedLyricInfo) {
      const hasTranslation = !!(cachedLyricInfo.tlyric && cachedLyricInfo.tlyric.trim().length > 0)
      if (hasTranslation || musicInfo.source !== 'tx') {
        return buildLyricInfo(cachedLyricInfo)
      }
    }
  }
  // lrcRequest = music[musicInfo.source].getLyric(musicInfo)
  return handleGetOnlineLyricInfo({ musicInfo, onToggleSource, isRefresh, allowToggleSource })
    .then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
      if (isFromCache) return buildLyricInfo(lyricInfo)

      const apiHasTranslation = !!(lyricInfo.tlyric && lyricInfo.tlyric.trim().length > 0)
      if (!apiHasTranslation && cachedLyricInfo?.lyric) {
        const merged = { ...lyricInfo, lyric: lyricInfo.lyric || cachedLyricInfo.lyric }
        if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, merged)
        else void saveLyric(targetMusicInfo, merged)
        return buildLyricInfo(merged)
      }

      if (targetMusicInfo.id == musicInfo.id) void saveLyric(musicInfo, lyricInfo)
      else void saveLyric(targetMusicInfo, lyricInfo)

      return buildLyricInfo(lyricInfo)
    })
    .catch(async (err) => {
      if (cachedLyricInfo?.lyric) {
        return buildLyricInfo(cachedLyricInfo)
      }
      throw err
    })
}
