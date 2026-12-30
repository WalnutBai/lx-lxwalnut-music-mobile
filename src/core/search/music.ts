import searchMusicState, { type Source } from '@/store/search/music/state'
import searchMusicActions, { type SearchResult } from '@/store/search/music/action'
import musicSdk from '@/utils/musicSdk'
import { searchLog } from '@/utils/log'
import { getMusicQualityInfo as wyGetMusicQualityInfo } from '@/utils/musicSdk/wy/quality_detail'
import { getBatchMusicQualityInfo as txGetBatchMusicQualityInfo } from '@/utils/musicSdk/tx/quality_detail'
import { fetchActualQualities as qsFetchActualQualities } from '@/utils/musicSdk/qs/musicDetail.js'
import { fetchActualQualities as jooxFetchActualQualities } from '@/utils/musicSdk/joox/musicDetail.js'
import { isSearchPlatformEnabled } from '@/core/onlineVisibility'

// 汽水搜索列表的档位展示顺序（与下载弹窗 fetchActualQualities 同源）
const QS_QUALITY_ORDER = ['master', 'atmos', 'hires', 'flac', '320k', '128k']
// JOOX 档位顺序与 joox/musicDetail.js 的 JOOX_QUALITY_ORDER 保持一致
const JOOX_QUALITY_ORDER = ['master', 'atmos', 'hires', 'flac', '320k', '128k']

const log = searchLog

/**
 * 把补全后的档位应用到搜索列表项。
 * 必须换成新对象引用：OnlineList/ListItem 的 memo 用
 * prevProps.item === nextProps.item 决定是否跳过渲染，原地改 meta 不会触发刷新，
 * 标签会一直停在搜索时的占位档位。同时写回 store，避免切走再切回命中缓存时回退。
 */
const applySupplementedItem = (
  item: LX.Music.MusicInfoOnline,
  next: {
    _qualitys: Record<string, { size: string | null }>
    qualitys: LX.Music.MusicQualityType[]
  }
) => {
  const meta = item.meta
  if (!meta) return
  const newItem = {
    ...item,
    meta: {
      ...meta,
      _qualitys: next._qualitys as LX.Music.MusicInfoOnline['meta']['_qualitys'],
      qualitys: next.qualitys,
    },
  } as LX.Music.MusicInfoOnline

  for (const listInfo of Object.values(searchMusicState.listInfos)) {
    const index = listInfo.list.indexOf(item)
    if (index > -1) listInfo.list[index] = newItem
  }
  global.app_event.musicInfoUpdate(newItem)
}

export const setSource: (typeof searchMusicActions)['setSource'] = (source) => {
  searchMusicActions.setSource(source)
}
export const setSearchText: (typeof searchMusicActions)['setSearchText'] = (text) => {
  searchMusicActions.setSearchText(text)
}
export const setListInfo: typeof searchMusicActions.setListInfo = (result, id, page) => {
  return searchMusicActions.setListInfo(result, id, page)
}

export const clearListInfo: typeof searchMusicActions.clearListInfo = (source) => {
  searchMusicActions.clearListInfo(source)
}

const supplementQuality = async (
  list: LX.Music.MusicInfoOnline[],
  source: string
): Promise<void> => {
  if (!list || list.length === 0) return

  try {
    if (source === 'wy') {
      const needsSupplement = list.filter((item) => {
        const qualitys = item.meta?._qualitys ?? {}
        return !qualitys.master && !qualitys.atmos
      })
      if (needsSupplement.length === 0) return

      const promises = needsSupplement.map((item) => {
        const songId = item.meta?.songId
        if (!songId) return Promise.resolve(null)
        const result = wyGetMusicQualityInfo(songId)
        return result.requestObj.promise.catch(() => null)
      })

      const results = await Promise.all(promises)
      results.forEach((info, index) => {
        if (!info) return
        const item = needsSupplement[index]
        const meta = item.meta
        if (!meta) return
        const _qualitys = { ...(meta._qualitys ?? {}) }
        const qualitys = [...(meta.qualitys ?? [])]
        let changed = false

        if (info._types.master && !_qualitys.master) {
          _qualitys.master = info._types.master
          qualitys.push({ type: 'master', size: info._types.master.size })
          changed = true
        }
        if (info._types.atmos && !_qualitys.atmos) {
          _qualitys.atmos = info._types.atmos
          qualitys.push({ type: 'atmos', size: info._types.atmos.size })
          changed = true
        }
        if (changed) applySupplementedItem(item, { _qualitys, qualitys })
      })
    } else if (source === 'tx') {
      const needsSupplement = list.filter((item) => {
        const qualitys = item.meta?._qualitys ?? {}
        return Object.keys(qualitys).length === 0
      })
      if (needsSupplement.length === 0) return

      const songList = needsSupplement
        .map((item) => ({ id: item.meta?.songId || item.meta?.id || item.meta?.songmid }))
        .filter((item): item is { id: string | number } => item.id != null)

      if (songList.length === 0) return

      const qualityMap = await txGetBatchMusicQualityInfo(songList).promise.catch(() => ({}))

      needsSupplement.forEach((item) => {
        const songId = item.meta?.songId || item.meta?.id || item.meta?.songmid
        if (songId == null) return
        const info = qualityMap[songId]
        if (!info) return

        const meta = item.meta
        if (!meta) return
        const _qualitys = { ...(meta._qualitys ?? {}) }
        const qualitys = [...(meta.qualitys ?? [])]
        let changed = false

        for (const [key, val] of Object.entries(info._types)) {
          if (!_qualitys[key]) {
            _qualitys[key] = val
            qualitys.push({ type: key as LX.Quality, size: val.size })
            changed = true
          }
        }
        if (changed) applySupplementedItem(item, { _qualitys, qualitys })
      })
    } else if (source === 'qs') {
      // 汽水与下载弹窗共用同一套判定：以网关 playable 明文档位为权威，
      // 按歌曲实际拥有的档位「重建」，没有的档位不展示。
      // 搜索接口本身不返回逐首音质，先用保守的 320k/128k 占位，查到后覆盖。
      // 每首要走 seo_track + 2×video/url + fplay 共 4 个请求，50 首全并发会触发
      // 火山/抖音限流导致 fplay 失败、回退 seo_track 两档（列表停在 HQ）。改为有界并发。
      const applyActual = (
        item: LX.Music.MusicInfoOnline,
        actual: Awaited<ReturnType<typeof qsFetchActualQualities>>
      ) => {
        if (!actual || !Object.keys(actual).length) return
        const meta = item.meta
        if (!meta) return

        const _qualitys: Record<string, { size: string | null }> = {}
        const qualitys: LX.Music.MusicQualityType[] = []
        for (const type of QS_QUALITY_ORDER) {
          const qInfo = (actual as Record<string, { size?: string }>)[type]
          if (!qInfo) continue
          _qualitys[type] = { size: qInfo.size ?? null }
          qualitys.push({ type: type as LX.Quality, size: qInfo.size ?? null })
        }
        if (!qualitys.length) return

        applySupplementedItem(item, { _qualitys, qualitys })
      }

      // 有界并发（保持 4 上限不增加限流风险）+ 每批完成即刻写回：
      // 原先等全部 50 首（13 批）跑完才一次性更新，用户要盯着 HQ 占位很久；
      // 现在每批回来就把真实档位 progressive 刷到列表，首屏体感明显更快。
      const CONCURRENCY = 4
      for (let i = 0; i < list.length; i += CONCURRENCY) {
        const batch = list.slice(i, i + CONCURRENCY)
        const batchResults = await Promise.all(
          batch.map((item) =>
            qsFetchActualQualities(item)
              .then((actual) => ({ item, actual }))
              .catch(() => ({ item, actual: null }))
          )
        )
        for (const { item, actual } of batchResults) applyActual(item, actual)
      }
    } else if (source === 'joox') {
      // JOOX 搜索接口不返回体积与逐首档位，这里用 music_express 的 Range 请求
      // 探测真实大小并「重建」档位：歌曲没有的档位不展示，避免列表里出现
      // 一个不存在的大体积标签。探测失败的档位同样不展示。
      // 每首 1 次歌曲页 + 6 个档位的 express/探测，有界并发避免把接口打限流。
      const applyActual = (
        item: LX.Music.MusicInfoOnline,
        actual: Awaited<ReturnType<typeof jooxFetchActualQualities>>
      ) => {
        if (!actual || !Object.keys(actual).length) return
        const meta = item.meta
        if (!meta) return

        const _qualitys: Record<string, { size: string | null }> = {}
        const qualitys: LX.Music.MusicQualityType[] = []
        for (const type of JOOX_QUALITY_ORDER) {
          const qInfo = (actual as Record<string, { size?: string }>)[type]
          if (!qInfo) continue
          _qualitys[type] = { size: qInfo.size ?? null }
          qualitys.push({ type: type as LX.Quality, size: qInfo.size ?? null })
        }
        if (!qualitys.length) return

        applySupplementedItem(item, { _qualitys, qualitys })
      }

      const CONCURRENCY = 4
      for (let i = 0; i < list.length; i += CONCURRENCY) {
        const batch = list.slice(i, i + CONCURRENCY)
        const batchResults = await Promise.all(
          batch.map((item) =>
            jooxFetchActualQualities(item)
              .then((actual) => ({ item, actual }))
              .catch(() => ({ item, actual: null }))
          )
        )
        for (const { item, actual } of batchResults) applyActual(item, actual)
      }
    }
  } catch {
    log.warn(`quality_supplement_failed source=${source} reason=unknown action=skip`)
  }
}

export const search = async (
  text: string,
  page: number,
  sourceId: Source
): Promise<LX.Music.MusicInfoOnline[]> => {
  const listInfo = searchMusicState.listInfos[sourceId]!
  if (!text) {
    return []
  }

  const key = `${page}__${text}`

  if (sourceId == 'all') {
    listInfo.key = key
    let task = []
    for (const source of searchMusicState.sources) {
      if (source == 'all') continue
      if (!isSearchPlatformEnabled(source)) continue

      if (!musicSdk[source]?.musicSearch) {
        log.warn(`source_skipped source=${source} reason=unsupported action=skip`)
        continue
      }

      task.push(
        (
          (musicSdk[source]?.musicSearch.search(
            text,
            page,
            searchMusicState.listInfos.all.limit,
            0,
            { enableSerpApi: false }
          ) as Promise<SearchResult>) ?? Promise.reject(new Error('source not found: ' + source))
        ).catch(() => {
          log.error(`request_failed keyword="${text}" source=${source} page=${page} reason=unknown`)
          return {
            allPage: 1,
            limit: 30,
            list: [],
            source,
            total: 0,
          }
        })
      )
    }

    return Promise.all(task).then((results: SearchResult[]) => {
      if (key != listInfo.key) {
        return []
      }
      setSearchText(text)
      setSource(sourceId)

      const finalList = setListInfo(results, page, text)
      for (const source of ['wy', 'tx', 'qs', 'joox'] as const) {
        const sourceList = finalList.filter((item) => item.source === source)
        if (sourceList.length) void supplementQuality(sourceList, source)
      }
      return finalList
    })
  } else {
    if (listInfo?.key == key && listInfo?.list.length) {
      return listInfo?.list
    }

    listInfo.key = key

    if (!musicSdk[sourceId]?.musicSearch) {
      log.error(`source_not_found source=${sourceId} reason=not_found`)
      return Promise.reject(new Error('source not found: ' + sourceId))
    }

    return (
      musicSdk[sourceId]?.musicSearch
        .search(text, page, listInfo.limit, 0, { enableSerpApi: sourceId == 'wy' })
        .then((data: SearchResult) => {
          if (key != listInfo.key) {
            return []
          }

          const finalList = setListInfo(data, page, text)
          void supplementQuality(finalList, sourceId)
          return finalList
        }) ?? Promise.reject(new Error('source not found: ' + sourceId))
    ).catch((err: any) => {
      log.error(`request_failed keyword="${text}" source=${sourceId} page=${page} reason=unknown`)
      if (listInfo.list.length && page == 1) clearListInfo(sourceId)
      throw err
    })
  }
}
