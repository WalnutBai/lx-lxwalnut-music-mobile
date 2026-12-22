import { getMusicQualityInfo as getWyQuality } from '@/utils/musicSdk/wy/quality_detail'
import { getBatchMusicQualityInfo as getTxQuality } from '@/utils/musicSdk/tx/quality_detail'
import { getBatchMusicQualityInfo as getKgQuality } from '@/utils/musicSdk/kg/quality_detail'
import { getMusicInfo as getMgMusicInfo } from '@/utils/musicSdk/mg/musicInfo'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/qs/musicDetail.js'
import { sourceTestLog } from '@/utils/log'
import type { SourceId } from './constants'

export const ID_MODE_HINTS: Record<string, string> = {
  tx: 'songmid（如 001L4ZKC2IwxIA）',
  wy: '数字歌曲 ID',
  kg: '文件 hash（32 位 hex）',
  kw: '暂不支持',
  mg: 'copyrightId',
  qs: '19 位 track_id',
}

export const supportsIdMode = (sourceId: string): boolean => sourceId !== 'kw'

const ID_LOOKUP_TIMEOUT_MS = 15 * 1000

const withTimeout = async <T>(task: Promise<T>, ms: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label}超时(${ms / 1000}秒)`)), ms)
  })
  try {
    return await Promise.race([task, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

interface IdSong {
  item: any
  display: string
}

const displayOf = (id: string, name?: string, singer?: string): string => {
  const title = (name || '').trim()
  if (!title) return `#${id}`
  const artist = (singer || '').trim()
  return artist ? `${title} - ${artist}` : title
}

export const songByIdForTest = async (
  sourceId: SourceId,
  rawId: string,
  sourceTag: string
): Promise<IdSong> => {
  const id = (rawId || '').trim()
  if (!id) throw new Error('歌曲 ID 不能为空')
  if (!supportsIdMode(sourceId)) {
    throw new Error('酷我暂不支持按 ID 测试（缺少按 id 取音质表的接口），请改用歌名匹配')
  }

  const sourceName = sourceId.toUpperCase() === 'TX' ? 'QQ' : sourceId.toUpperCase()

  switch (sourceId) {
    case 'wy': {
      const info = await withTimeout(
        getWyQuality(id).requestObj.promise as unknown as Promise<{
          types: any[]
          _types: Record<string, any>
        }>,
        ID_LOOKUP_TIMEOUT_MS,
        `${sourceName} 按 id 取音质表`
      )
      if (!info || !Object.keys(info._types || {}).length) {
        throw new Error(`未查到 id=${id} 的音质信息（检查 ID 是否正确）`)
      }
      sourceTestLog.info(
        `[${sourceTag}] 按 id 取歌: ${id} 档位=${Object.keys(info._types).join('/')}`
      )
      return {
        item: { songmid: id, id, name: '', singer: '', types: info.types, _types: info._types },
        display: displayOf(id),
      }
    }
    case 'tx': {
      const map = await withTimeout(
        getTxQuality([{ id }]).promise as unknown as Promise<Record<string, any>>,
        ID_LOOKUP_TIMEOUT_MS,
        `${sourceName} 按 id 取音质表`
      )
      const found = map?.[id]
      if (!found || !Object.keys(found._types || {}).length) {
        throw new Error(`未查到 id=${id} 的音质信息（QQ 的 id 是 songmid，检查是否填错）`)
      }
      sourceTestLog.info(
        `[${sourceTag}] 按 id 取歌: ${id} 档位=${Object.keys(found._types).join('/')}`
      )
      return {
        item: { songmid: id, id, name: '', singer: '', types: found.types, _types: found._types },
        display: displayOf(id),
      }
    }
    case 'kg': {
      const map = await withTimeout(
        getKgQuality([id]).promise as unknown as Promise<Record<string, any>>,
        ID_LOOKUP_TIMEOUT_MS,
        `${sourceName} 按 id 取音质表`
      )
      const found = map?.[id]
      if (!found || !Object.keys(found._types || {}).length) {
        throw new Error(`未查到 hash=${id} 的音质信息（酷狗的 id 是文件 hash）`)
      }
      sourceTestLog.info(
        `[${sourceTag}] 按 id 取歌: ${id} 档位=${Object.keys(found._types).join('/')}`
      )
      return {
        item: {
          songmid: id,
          hash: id,
          id,
          name: '',
          singer: '',
          types: found.types,
          _types: found._types,
        },
        display: displayOf(id),
      }
    }
    case 'qs': {
      const detailed = await withTimeout(
        fetchAndApplyDetailedQuality(
          {
            songmid: id,
            source: 'qs',
            meta: { qualitys: [], _qualitys: {} },
          } as any,
          true
        ),
        ID_LOOKUP_TIMEOUT_MS,
        `${sourceName} 按 id 取音质表`
      )
      const _types = detailed?.meta?._qualitys || {}
      if (!Object.keys(_types).length) throw new Error(`未查到 id=${id} 的汽水音质信息`)
      sourceTestLog.info(`[${sourceTag}] 按 id 取歌: ${id} 档位=${Object.keys(_types).join('/')}`)
      return {
        item: {
          songmid: id,
          id,
          name: '',
          singer: '',
          types: detailed.meta.qualitys,
          _types,
        },
        display: displayOf(id),
      }
    }
    case 'mg': {
      const info = await withTimeout(
        getMgMusicInfo(id) as Promise<any>,
        ID_LOOKUP_TIMEOUT_MS,
        `${sourceName} 按 id 取歌`
      )
      if (!info) throw new Error(`未查到 copyrightId=${id} 对应的歌曲`)
      const _types = info._types || {}
      if (!Object.keys(_types).length) throw new Error(`id=${id} 没有可用的音质档位信息`)
      sourceTestLog.info(
        `[${sourceTag}] 按 id 取歌: ${id} ${info.name || ''} 档位=${Object.keys(_types).join('/')}`
      )
      return {
        item: { ...info, songmid: info.songmid || id, copyrightId: info.copyrightId || id },
        display: displayOf(id, info.name, info.singer),
      }
    }
    default:
      throw new Error(`该平台暂不支持按 ID 测试（支持 QQ / 网易 / 酷狗 / 咪咕）`)
  }
}
