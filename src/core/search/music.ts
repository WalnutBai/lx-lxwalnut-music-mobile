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
      const songList = list
        .map((item) => ({ id: item.meta?.songId || item.meta?.id || item.meta?.songmid }))
        .filter((item): item is { id: string | number } => item.id != null)

      if (songList.length === 0) return

      const qualityMap = await txGetBatchMusicQualityInfo(songList).promise.catch(() => ({}))

      list.forEach((item) => {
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
  } catch (err) {
    log.warn('[Search Music] 补充音质信息失败:', err)
  }
}

export const search = async (
  text: string,
  page: number,
  sourceId: Source
): Promise<LX.Music.MusicInfoOnline[]> => {
  assertQishuiEnabled(sourceId)
  // ⚠️ 这里用 console 而不是 searchLog.info：searchLog.info 是个空函数（见 utils/searchLog.ts），
  //    而 log.* 全部被 common.isEnableLog 开关门控（默认 false）。
  //    结果就是「搜索失败」时控制台一片空白 —— 加一条不受门控的起始行，失败时能对上号。
  console.log(`[搜索] 开始 关键词="${text}" page=${page} source=${sourceId}`)
  log.info('========== [Search Music] 搜索开始 ==========')
  log.info('[Search Music] 参数:')
  log.info('  - 关键词: "' + text + '"')
  log.info('  - 页码: ' + page)
  log.info('  - 源ID: ' + sourceId)
  log.info('[Search Music] 可用源列表: ' + searchMusicState.sources.join(', '))
  log.info('[Search Music] musicSdk keys: ' + Object.keys(musicSdk).join(', '))

  const listInfo = searchMusicState.listInfos[sourceId]!
  if (!text) {
    log.info('[Search Music] 文本为空，返回空数组')
    return []
  }

  const key = `${page}__${text}`
  log.info('[Search Music] 缓存key: ' + key)

  if (sourceId == 'all') {
    log.info('[Search Music] 聚合搜索模式')
    listInfo.key = key
    let task = []
    for (const source of searchMusicState.sources) {
      if (source == 'all' || (source === 'qs' && !isQishuiEnabled())) continue

      log.info('[Search Music] 检查源 "' + source + '":')
      log.info('  - musicSdk[' + source + '] 存在: ' + !!musicSdk[source])
      log.info('  - musicSdk[' + source + '].musicSearch 存在: ' + !!musicSdk[source]?.musicSearch)

      if (!musicSdk[source]?.musicSearch) {
        log.warn('[Search Music] 源 "' + source + '" 没有 musicSearch，跳过')
        continue
      }

      log.info('[Search Music] 添加源 "' + source + '" 到搜索任务')
      task.push(
        (
          (musicSdk[source]?.musicSearch.search(
            text,
            page,
            searchMusicState.listInfos.all.limit,
            0,
            { enableSerpApi: false }
          ) as Promise<SearchResult>) ?? Promise.reject(new Error('source not found: ' + source))
        ).catch((error: any) => {
          log.error('[Search Music] 源 "' + source + '" 搜索失败: ' + error.message)
          // 聚合搜索里单个源失败会被吞成空列表（不影响其它源），但必须留下痕迹，
          // 否则界面只是「少了一个源的歌」，完全查不出是哪个源、为什么挂。2026-09-19
          console.error(
            `[搜索 ✗] 聚合模式 源=${source} 关键词="${text}" page=${page} 失败：name=${
              error?.name
            } message=${error?.message} stack=${error?.stack}`,
            error
          )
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

    log.info('[Search Music] 共 ' + task.length + ' 个搜索任务')
    return Promise.all(task).then((results: SearchResult[]) => {
      log.info('[Search Music] 所有搜索任务完成')
      log.info('[Search Music] 结果统计:')
      results.forEach((r, i) => {
        log.info(
          '  - 结果 ' +
            (i + 1) +
            ': 源=' +
            r.source +
            ', 数量=' +
            r.list.length +
            ', 总页数=' +
            r.allPage
        )
      })

      if (key != listInfo.key) {
        log.info('[Search Music] key不匹配，返回空数组')
        return []
      }
      setSearchText(text)
      setSource(sourceId)

      const finalList = setListInfo(results, page, text)
      for (const source of ['wy', 'tx'] as const) {
        const sourceList = finalList.filter((item) => item.source === source)
        if (sourceList.length) void supplementQuality(sourceList, source)
      }
      log.info('[Search Music] 最终列表长度: ' + finalList.length)
      log.info('========== [Search Music] 搜索完成 ==========')
      return finalList
    })
  } else {
    log.info('[Search Music] 单源搜索模式: ' + sourceId)
    log.info('[Search Music] 检查 musicSdk[' + sourceId + ']:')
    log.info('  - 存在: ' + !!musicSdk[sourceId])
    log.info('  - musicSearch 存在: ' + !!musicSdk[sourceId]?.musicSearch)

    if (listInfo?.key == key && listInfo?.list.length) {
      log.info('[Search Music] 使用缓存结果')
      return listInfo?.list
    }

    listInfo.key = key

    if (!musicSdk[sourceId]?.musicSearch) {
      log.error('[Search Music] 源 "' + sourceId + '" 不存在或没有 musicSearch')
      return Promise.reject(new Error('source not found: ' + sourceId))
    }

    log.info('[Search Music] 调用 musicSdk[' + sourceId + '].musicSearch.search(...)')
    return (
      musicSdk[sourceId]?.musicSearch
        .search(text, page, listInfo.limit, 0, { enableSerpApi: sourceId == 'wy' })
        .then((data: SearchResult) => {
          log.info('[Search Music] 源 "' + sourceId + '" 搜索成功')
          log.info('  - 结果数量: ' + data.list.length)
          log.info('  - 总页数: ' + data.allPage)
          log.info('  - 总数: ' + data.total)

          if (key != listInfo.key) {
            log.info('[Search Music] key不匹配，返回空数组')
            return []
          }

          const finalList = setListInfo(data, page, text)
          void supplementQuality(finalList, sourceId)
          log.info('[Search Music] 最终列表长度: ' + finalList.length)
          log.info('========== [Search Music] 搜索完成 ==========')
          return finalList
        }) ?? Promise.reject(new Error('source not found: ' + sourceId))
    ).catch((err: any) => {
      log.error('[Search Music] 源 "' + sourceId + '" 搜索失败: ' + err.message)
      log.error('========== [Search Music] 搜索错误 ==========')
      // 搜索失败时界面只有一句「加载失败」；这里把完整原因（含堆栈）落到控制台。
      console.error(
        `[搜索 ✗] 单源模式 源=${sourceId} 关键词="${text}" page=${page} 失败：name=${
          err?.name
        } message=${err?.message} stack=${err?.stack}`,
        err
      )
      if (listInfo.list.length && page == 1) clearListInfo(sourceId)
      throw err
    })
  }
}
