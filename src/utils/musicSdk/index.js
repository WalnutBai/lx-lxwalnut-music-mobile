import kw from './kw'
import kg from './kg'
import tx from './tx'
import wy from './wy'
import mg from './mg'
import qs from './qs'
import joox from './joox'
import am from './am'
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
      name: '汽水音乐',
      id: 'qs',
    },
    {
      name: 'JOOX音乐',
      id: 'joox',
    },
    {
      name: 'Apple Music',
      id: 'am',
    },
    {
      name: '哔哩哔哩',
      id: 'bilibili',
    },
  ],
  kw,
  kg,
  tx,
  wy,
  mg,
  qs,
  joox,
  am,
  bilibili,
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
  const excludeSource = ['xm', 'bilibili']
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
    if (!fInterval || !intv) return true
    return Math.abs(fInterval - intv) < 5
  }
  const isIncludesName = (name) => fMusicName.includes(name) || name.includes(fMusicName)
  const isIncludesSinger = (singer) =>
    fSinger ? fSinger.includes(singer) || singer.includes(fSinger) : true
  const isEqualsAlbum = (album) => (fAlbumName ? fAlbumName == album : true)

  const result = lists
    .map((source) => {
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
      for (const item of source.list) {
        if (item.name == null) continue
        if (item.fSinger == fSinger && isIncludesName(item.fMusicName)) {
          return item
        }
      }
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
      for (const item of source.list) {
        if (item.name == null) continue
        if (item.fMusicName == fMusicName) {
          return item
        }
      }
      for (const item of source.list) {
        if (item.name == null) continue
        if (isIncludesName(item.fMusicName)) {
          return item
        }
      }
      return null
    })
    .filter((s) => s)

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

  sortByPlatformPriority(newResult)

  console.log(
    `[SEARCH][cross_platform] matched=${newResult.length} order=${newResult.map((i) => i.source).join(' > ')}`
  )

  return newResult
}
