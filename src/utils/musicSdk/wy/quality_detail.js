import { httpFetch } from '../../request'
import { headers, timeout } from '../options'
import { sizeFormate } from '../../index'

// 音质档位表：网易 /api/song/music/detail/get 的字段 -> lx 档位。
// 顺序即展示顺序（低 -> 高），与 core/music/utils 的 QUALITY_RANK 反向一致。
// jm = 母带(master, 192kHz)，je = 杜比全景声(atmos)，hr = hires，sq = flac。
const QUALITY_FIELDS = [
  { field: 'l', type: '128k' },
  { field: 'm', type: '128k' },
  { field: 'h', type: '320k' },
  { field: 'sq', type: 'flac' },
  { field: 'hr', type: 'hires' },
  { field: 'je', type: 'atmos' },
  { field: 'jm', type: 'master' },
]

export const getMusicQualityInfo = (id) => {
  const requestObj = httpFetch(`https://music.163.com/api/song/music/detail/get?songId=${id}`, {
    method: 'get',
    timeout,
    headers,
  })

  const types = []
  const _types = {}

  requestObj.promise = requestObj.promise.then(({ statusCode, body }) => {
    if (statusCode != 200 || body?.code != 200) return Promise.reject(new Error('获取音质信息失败'))

    const data = body.data
    if (!data) return Promise.reject(new Error('获取音质信息失败'))

    types.length = 0
    Object.keys(_types).forEach((key) => delete _types[key])

    // 每个档位独立取值：旧实现里 jm/je 复用了外层 size 变量，
    // 母带/Atmos 会拿到上一个分支的体积（甚至是 undefined），这里逐档重算。
    for (const { field, type } of QUALITY_FIELDS) {
      const item = data[field]
      if (item == null || item.size == null) continue
      // 同名档位（如 l/m 都映射 128k）只保留先命中的那个，避免重复条目
      if (_types[type]) continue
      const size = sizeFormate(item.size)
      types.push({ type, size })
      _types[type] = { size }
    }

    return { types: [...types], _types: { ..._types } }
  })

  return { requestObj, types, _types }
}

export const getBatchMusicQualityInfo = async (idList) => {
  const ids = idList.filter((id) => id)

  const qualityPromises = ids.map((id) => {
    const result = getMusicQualityInfo(id)
    return result.requestObj.promise.catch((err) => {
      console.error(
        `[WY][quality] get_song_quality_info_failed id=${id}:`,
        err instanceof Error ? err.message : err
      )
      return { types: [], _types: {} }
    })
  })

  const qualityResults = await Promise.all(qualityPromises)

  const qualityInfoMap = {}
  ids.forEach((id, index) => {
    qualityInfoMap[id] = qualityResults[index] || { types: [], _types: {} }
  })

  return qualityInfoMap
}
