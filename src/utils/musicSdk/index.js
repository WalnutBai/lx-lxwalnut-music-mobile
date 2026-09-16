import qs from './qs'
import kw from './kw'
import kg from './kg'
import tx from './tx'
import wy from './wy'
import mg from './mg'
import bilibili from './bilibili'
import { supportQuality } from './api-source'

const sources = {
  sources: [
    {
      name: '酷我音乐',
      id: 'kw',
    },
    {
      name: '酷狗音乐',
      id: 'kg',
    },
    {
      name: 'QQ音乐',
      id: 'tx',
    },
    {
      name: '网易音乐',
      id: 'wy',
    },
    {
      name: '咪咕音乐',
      id: 'mg',
    },
    {
      name: '哔哩哔哩',
      id: 'bilibili',
    },
    {
      name: '汽水音乐',
      id: 'qs',
    },
  ],
  kw,
  kg,
  tx,
  wy,
  mg,
  bilibili,
  qs,
}

const musicSdk = {
  ...sources,
  supportQuality,
}

export default musicSdk

export const init = () => {
  const tasks = []
  for (let source of sources.sources) {
    let sm = sources[source.id]
    sm && sm.init && tasks.push(sm.init())
  }
  return Promise.all(tasks)
}

export const searchMusic = async ({ name, singer, source: s, limit = 25 }) => {
  const trimStr = (str) => (typeof str == 'string' ? str.trim() : str)
  const musicName = trimStr(name)
  const tasks = []
  // 排除规则：
  // - 'xm'（小爱）始终排除：其 musicSearch 不参与跨平台匹配。
  // - 'bilibili' 始终排除：不能从其它平台自动切到 bilibili。
  // - 'qs'（汽水）单向排除：**其它平台不允许自动切换到汽水**；
  //   但汽水本身的歌允许切出去（因此当 s === 'qs' 时不排除，让它能搜到其它 5 个平台）。
  //   2026-09-16 修：原先写成「未启用汽水才排除」，导致启用汽水后
  //   其它平台会把它当候选目标自动切换过去。
  const excludeSource = ['xm', 'bilibili']
  if (s !== 'qs') excludeSource.push('qs')
  for (const source of sources.sources) {
    if (!sources[source.id].musicSearch || source.id == s || excludeSource.includes(source.id))
      continue
    tasks.push(
      sources[source.id].musicSearch
        .search(`${musicName} ${singer || ''}`.trim(), 1, limit)
        .catch((_) => null)
    )
  }
  return (await Promise.all(tasks)).filter((s) => s)
}

export const findMusic = async (musicInfo) => {
  const { name, singer, albumName, interval, source: s } = musicInfo

  const lists = await searchMusic({ name, singer, source: s, limit: 25 })

  console.log(`[跨平台搜索] ========== 开始搜索 ==========`)
  console.log(
    `[跨平台搜索] 歌曲: "${name}" | 歌手: "${singer}" | 时长: ${interval} | 排除平台: ${s}`
  )
  console.log(
    `[跨平台搜索] 搜索结果: ${lists.map((l) => `${l.source}(${l.list.length}首)`).join(', ') || '无'}`
  )
  for (const source of lists) {
    console.log(`[跨平台搜索] --- ${source.source} 前5首 ---`)
    source.list.slice(0, 5).forEach((item, i) => {
      console.log(
        `[跨平台搜索]   ${i + 1}. name="${item.name}" singer="${item.singer}" interval="${item.interval}" album="${item.albumName || ''}"`
      )
    })
  }

  const singersRxp = /、|&|;|；|\/|,|，|\|/
  const sortSingle = (singer) =>
    singersRxp.test(singer)
      ? singer
          .split(singersRxp)
          .sort((a, b) => a.localeCompare(b))
          .join('、')
      : singer || ''
  const sortMusic = (arr, callback) => {
    const tempResult = []
    for (let i = arr.length - 1; i > -1; i--) {
      const item = arr[i]
      if (callback(item)) {
        delete item.fSinger
        delete item.fMusicName
        delete item.fAlbumName
        delete item.fInterval
        tempResult.push(item)
        arr.splice(i, 1)
      }
    }
    tempResult.reverse()
    return tempResult
  }
  const getIntv = (interval) => {
    if (!interval) return 0
    let intvArr = interval.split(':')
    let intv = 0
    let unit = 1
    while (intvArr.length) {
      intv += parseInt(intvArr.pop()) * unit
      unit *= 60
    }
    return intv
  }
  const trimStr = (str) => (typeof str == 'string' ? str.trim() : str || '')
  const filterStr = (str) =>
    typeof str == 'string'
      ? str.replace(/[\s'.,，&"\u201c\u201d、\(\)（）`~\-<>\|\/\]\[!！:：]/g, '')
      : String(str || '')
  const fMusicName = filterStr(name).toLowerCase()
  const fSinger = filterStr(sortSingle(singer)).toLowerCase()
  const fAlbumName = filterStr(albumName).toLowerCase()
  const fInterval = getIntv(interval)

  const isEqualsInterval = (intv) => {
    // 如果本地时长为0（如WebDAV文件），跳过时长匹配
    if (!fInterval || !intv) return true
    return Math.abs(fInterval - intv) < 5
  }
  const isIncludesName = (name) => fMusicName.includes(name) || name.includes(fMusicName)
  const isIncludesSinger = (singer) =>
    fSinger ? fSinger.includes(singer) || singer.includes(fSinger) : true
  const isEqualsAlbum = (album) => (fAlbumName ? fAlbumName == album : true)

  const result = lists
    .map((source) => {
      // 优先级1：歌名完全相等 + 歌手包含
      for (const item of source.list) {
        item.name = trimStr(item.name)
        item.singer = trimStr(item.singer)
        item.fSinger = filterStr(sortSingle(item.singer).toLowerCase())
        item.fMusicName = filterStr(String(item.name ?? '').toLowerCase())
        item.fAlbumName = filterStr(String(item.albumName ?? '').toLowerCase())
        item.fInterval = getIntv(item.interval)

        if (!isEqualsInterval(item.fInterval)) {
          item.name = null
          continue
        }
        if (item.fMusicName == fMusicName && isIncludesSinger(item.fSinger)) {
          return item
        }
      }
      // 优先级2：歌手完全相等 + 歌名包含
      for (const item of source.list) {
        if (item.name == null) continue
        if (item.fSinger == fSinger && isIncludesName(item.fMusicName)) {
          return item
        }
      }
      // 优先级3：专辑相等 + 歌手包含 + 歌名包含
      for (const item of source.list) {
        if (item.name == null) continue
        if (
          isEqualsAlbum(item.fAlbumName) &&
          isIncludesSinger(item.fSinger) &&
          isIncludesName(item.fMusicName)
        ) {
          return item
        }
      }
      // 优先级4：歌名完全相等（不考虑歌手专辑）
      for (const item of source.list) {
        if (item.name == null) continue
        if (item.fMusicName == fMusicName) {
          return item
        }
      }
      // 优先级5：歌名包含（不考虑歌手专辑）
      for (const item of source.list) {
        if (item.name == null) continue
        if (isIncludesName(item.fMusicName)) {
          return item
        }
      }
      return null
    })
    .filter((s) => s)

  // 换源平台优先级：同等匹配度下优先尝试 wy > tx > kg > kw > mg
  const PLATFORM_PRIORITY = { tx: 1, wy: 2, kg: 3, kw: 4 }
  const sortByPlatformPriority = (arr) =>
    arr.sort((a, b) => (PLATFORM_PRIORITY[a.source] ?? 99) - (PLATFORM_PRIORITY[b.source] ?? 99))

  const newResult = []
  if (result.length) {
    newResult.push(
      ...sortByPlatformPriority(
        sortMusic(
          result,
          (item) =>
            item.fSinger == fSinger && item.fMusicName == fMusicName && item.interval == interval
        )
      )
    )
    newResult.push(
      ...sortByPlatformPriority(
        sortMusic(
          result,
          (item) =>
            item.fMusicName == fMusicName &&
            item.fSinger == fSinger &&
            item.fAlbumName == fAlbumName
        )
      )
    )
    newResult.push(
      ...sortByPlatformPriority(
        sortMusic(result, (item) => item.fSinger == fSinger && item.fMusicName == fMusicName)
      )
    )
    newResult.push(
      ...sortByPlatformPriority(
        sortMusic(result, (item) => item.fMusicName == fMusicName && item.interval == interval)
      )
    )
    newResult.push(
      ...sortByPlatformPriority(
        sortMusic(result, (item) => item.fSinger == fSinger && item.interval == interval)
      )
    )
    newResult.push(
      ...sortByPlatformPriority(sortMusic(result, (item) => item.interval == interval))
    )
    newResult.push(
      ...sortByPlatformPriority(sortMusic(result, (item) => item.fMusicName == fMusicName))
    )
    newResult.push(...sortByPlatformPriority(sortMusic(result, (item) => item.fSinger == fSinger)))
    newResult.push(
      ...sortByPlatformPriority(sortMusic(result, (item) => item.fAlbumName == fAlbumName))
    )
    for (const item of result) {
      delete item.fSinger
      delete item.fMusicName
      delete item.fAlbumName
      delete item.fInterval
    }
  }

  console.log(`[跨平台搜索] ========== 搜索完成 ==========`)
  console.log(`[跨平台搜索] 匹配结果: ${newResult.length}首`)
  for (const item of newResult) {
    console.log(
      `[跨平台搜索]   ${item.source} | ${item.name} - ${item.singer} | 时长: ${item.interval}`
    )
  }

  sortByPlatformPriority(newResult)

  console.log(`[跨平台搜索] 排序后: ${newResult.map((i) => i.source).join(' > ')}`)

  return newResult
}
