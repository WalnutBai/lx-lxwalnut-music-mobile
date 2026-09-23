import searchMusicState, { type Source } from '@/store/search/music/state'
import searchMusicActions, { type SearchResult } from '@/store/search/music/action'
import musicSdk from '@/utils/musicSdk'
import { searchLog } from '@/utils/searchLog'
import { getMusicQualityInfo as wyGetMusicQualityInfo } from '@/utils/musicSdk/wy/quality_detail'
import { getBatchMusicQualityInfo as txGetBatchMusicQualityInfo } from '@/utils/musicSdk/tx/quality_detail'
import { assertQishuiEnabled, isQishuiEnabled } from '@/core/qishui'

const log = searchLog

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
      results.forEach((info, idx) => {
        if (!info) return
        const item = needsSupplement[idx]
        const meta = item.meta
        meta._qualitys ??= {}
        meta.qualitys ??= []
        let changed = false

        if (info._types.master && !meta._qualitys.master) {
          meta._qualitys.master = info._types.master
          meta.qualitys.push({ type: 'master', size: info._types.master.size })
          changed = true
        }
        if (info._types.atmos && !meta._qualitys.atmos) {
          meta._qualitys.atmos = info._types.atmos
          meta.qualitys.push({ type: 'atmos', size: info._types.atmos.size })
          changed = true
        }
        if (changed) global.app_event.musicInfoUpdate(item)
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
        meta._qualitys ??= {}
        meta.qualitys ??= []
        let changed = false

        for (const [key, val] of Object.entries(info._types)) {
          if (!meta._qualitys[key]) {
            meta._qualitys[key] = val
            meta.qualitys.push({ type: key as LX.Quality, size: val.size })
            changed = true
          }
        }
        if (changed) global.app_event.musicInfoUpdate(item)
      })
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
  assertQishuiEnabled(sourceId)

  const listInfo = searchMusicState.listInfos[sourceId]!
  if (!text) {
    return []
  }

  const key = `${page}__${text}`

  if (sourceId == 'all') {
    listInfo.key = key
    let task = []
    for (const source of searchMusicState.sources) {
      if (source == 'all' || (source === 'qs' && !isQishuiEnabled())) continue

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
      for (const source of ['wy', 'tx'] as const) {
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
