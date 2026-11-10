import { saveLyric, saveMusicUrl, getPlayerLyric } from '@/utils/data'

import {
  buildLyricInfo,
  getCachedLyricInfo,
  getOnlineOtherSourceLyricByLocal,
  getOnlineOtherSourceLyricInfo,
  getOnlineOtherSourceMusicUrl,
  getOnlineOtherSourceMusicUrlByLocal,
  getOnlineOtherSourcePicByLocal,
  getOnlineOtherSourcePicUrl,
  getOtherSource,
} from './utils'
import { getLocalFilePath } from '@/utils/music'
import { readLyric, readPic } from '@/utils/localMediaMetadata'
import { stat } from '@/utils/fs'

import { searchMusic } from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'

let webDAVModule: typeof import('@/core/webdavMusic/drive') | null = null
let webDAVLog: {
  info: (...args: unknown[]) => void
  warn: (...args: unknown[]) => void
  error: (...args: unknown[]) => void
} | null = null

const loadWebDAVModule = async () => {
  if (!webDAVModule) {
    webDAVModule = await import('@/core/webdavMusic/drive')
    const logger = await import('@/core/webdavMusic/logger')
    webDAVLog = logger.webDAVLog
  }
  return webDAVModule
}

const getOtherSourceByLocal = async <T>(
  musicInfo: LX.Music.MusicInfoLocal,
  handler: (infos: LX.Music.MusicInfoOnline[]) => Promise<T>
) => {
  let result: LX.Music.MusicInfoOnline[] = []

  const tryHandler = async (sources: LX.Music.MusicInfoOnline[]) => {
    if (sources.length) {
      try {
        return await handler(sources)
      } catch {}
    }
    return null
  }

  result = await getOtherSource(musicInfo)
  const handlerResult = await tryHandler(result)
  if (handlerResult !== null) return handlerResult

  if (musicInfo.name.includes('-')) {
    const [name, singer] = musicInfo.name.split('-').map((val) => val.trim())
    result = await getOtherSource(
      {
        ...musicInfo,
        name,
        singer,
      },
      true
    )
    const handlerResult1 = await tryHandler(result)
    if (handlerResult1 !== null) return handlerResult1

    result = await getOtherSource(
      {
        ...musicInfo,
        name: singer,
        singer: name,
      },
      true
    )
    const handlerResult2 = await tryHandler(result)
    if (handlerResult2 !== null) return handlerResult2
  }

  let fileName =
    (await stat(musicInfo.meta.filePath).catch(() => ({ name: null }))).name ??
    musicInfo.meta.filePath.split(/\/|\\/).at(-1)
  if (fileName) {
    fileName = fileName.substring(0, fileName.lastIndexOf('.'))
    if (fileName != musicInfo.name) {
      if (fileName.includes('-')) {
        const [name, singer] = fileName.split('-').map((val) => val.trim())
        result = await getOtherSource(
          {
            ...musicInfo,
            name,
            singer,
          },
          true
        )
        const handlerResult3 = await tryHandler(result)
        if (handlerResult3 !== null) return handlerResult3

        result = await getOtherSource(
          {
            ...musicInfo,
            name: singer,
            singer: name,
          },
          true
        )
        const handlerResult4 = await tryHandler(result)
        if (handlerResult4 !== null) return handlerResult4
      } else {
        result = await getOtherSource(
          {
            ...musicInfo,
            name: fileName,
            singer: '',
          },
          true
        )
        const handlerResult5 = await tryHandler(result)
        if (handlerResult5 !== null) return handlerResult5
      }
    }
  }

  const fuzzyResults = await searchMusic({
    name: musicInfo.name,
    singer: '',
    source: '',
  })

  if (fuzzyResults.length > 0) {
    const allOnlineResults: LX.Music.MusicInfoOnline[] = []
    for (const source of fuzzyResults) {
      allOnlineResults.push(
        ...source.list.map((s) => toNewMusicInfo(s) as LX.Music.MusicInfoOnline)
      )
    }

    const sortedResults = allOnlineResults.sort((a, b) => {
      const name = musicInfo.name.toLowerCase()
      const aMatch = a.name.toLowerCase().includes(name) || name.includes(a.name.toLowerCase())
      const bMatch = b.name.toLowerCase().includes(name) || name.includes(b.name.toLowerCase())
      if (aMatch && !bMatch) return -1
      if (!aMatch && bMatch) return 1
      return 0
    })

    const handlerResult6 = await tryHandler(sortedResults)
    if (handlerResult6 !== null) return handlerResult6
  }

  throw new Error('source not found')
}

export const getMusicUrl = async ({
  musicInfo,
  isRefresh,
  allowToggleSource = true,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
  allowToggleSource?: boolean
}): Promise<string> => {
  const isWebDAV = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
  console.log(
    `[LOCAL][url] start id=${musicInfo.id} name="${musicInfo.name}" webdav=${isWebDAV} refresh=${isRefresh} allowToggle=${allowToggleSource}`
  )
  if (isWebDAV) {
    const module = await loadWebDAVModule()
    const streamUrl = await module.getWebDAVDownloadUrl(musicInfo as LX.WebDAV.MusicInfo)
    console.log(`[LOCAL][url] route=webdav url=${streamUrl || 'empty'}`)
    return streamUrl
  }

  if (!isRefresh) {
    const path = await getLocalFilePath(musicInfo)
    if (path) {
      console.log(`[LOCAL][url] route=local_file url=${path}`)
      return path
    }
  }

  try {
    return await getOnlineOtherSourceMusicUrlByLocal(musicInfo, isRefresh).then(
      ({ url, quality, isFromCache }) => {
        console.log(
          `[LOCAL][url] route=online_match quality=${quality} cache=${isFromCache} url=${url || 'empty'}`
        )
        if (!isFromCache) void saveMusicUrl(musicInfo, quality, url)
        return url
      }
    )
  } catch (err) {
    console.log(
      `[LOCAL][url] route=online_match result=miss reason=${err instanceof Error ? err.message : String(err)}`
    )
  }

  if (!allowToggleSource) {
    console.log('[LOCAL][url] route=toggle_source skipped reason=not_allowed')
    throw new Error('failed')
  }

  console.log('[LOCAL][url] route=toggle_source action=search_other_source')

  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourceMusicUrl({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(
      ({
        url,
        quality: targetQuality,
        qualityDeclared,
        musicInfo: targetMusicInfo,
        isFromCache,
      }) => {
        // saveLyric(musicInfo, data.lyricInfo)
        if (!isFromCache && qualityDeclared) void saveMusicUrl(targetMusicInfo, targetQuality, url)

        return url
      }
    )
  })
}

export const getPicUrl = async ({
  musicInfo,
  listId,
  isRefresh,
  skipFilePic,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  listId?: string | null
  isRefresh: boolean
  skipFilePic?: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<string> => {
  const isWebDAVMusic = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
  console.log(
    `[LOCAL][pic] start id=${musicInfo.id} filePath=${musicInfo.meta.filePath} webdav=${isWebDAVMusic} refresh=${isRefresh} skipFilePic=${!!skipFilePic}`
  )

  if (!isRefresh && !skipFilePic) {
    if (isWebDAVMusic) {
      if (musicInfo.meta.picUrl) {
        return musicInfo.meta.picUrl
      }
      return ''
    }

    let pic = await readPic(musicInfo.meta.filePath).catch(() => null)
    if (pic) {
      if (pic.startsWith('/')) pic = `file://${pic}`
      console.log(`[LOCAL][pic] route=embedded_file pic=${pic}`)
      return pic
    }

    if (musicInfo.meta.picUrl && !musicInfo.meta.picUrl.includes('local-media-covers')) {
      console.log(`[LOCAL][pic] route=cached_meta pic=${musicInfo.meta.picUrl}`)
      return musicInfo.meta.picUrl
    }
  }

  if (isWebDAVMusic) {
    return ''
  }

  console.log('[LOCAL][pic] route=online_match action=search_by_tag')
  try {
    const result = await getOnlineOtherSourcePicByLocal(musicInfo)
    console.log(`[LOCAL][pic] route=online_match result=hit pic=${result.url || 'empty'}`)
    return result.url
  } catch (err) {
    console.log(
      `[LOCAL][pic] route=online_match result=miss reason=${err instanceof Error ? err.message : String(err)}`
    )
    webDAVLog?.warn('getPicUrl: getOnlineOtherSourcePicByLocal failed', { err })
  }

  console.log('[LOCAL][pic] route=toggle_source action=search_cross_platform')
  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourcePicUrl({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(async ({ url, musicInfo: targetMusicInfo, isFromCache }) => {
      return url
    })
  })
}

const parseInlineTagTime = (minutes: string, seconds: string, fraction = ''): number => {
  const ms = fraction ? Number(fraction.padEnd(3, '0')) : 0
  return Number(minutes) * 60000 + Number(seconds) * 1000 + ms
}

const formatLxTime = (time: number): string => {
  const minutes = Math.floor(time / 60000)
    .toString()
    .padStart(2, '0')
  const seconds = Math.floor((time % 60000) / 1000)
    .toString()
    .padStart(2, '0')
  return `${minutes}:${seconds}.${Math.floor(time % 1000)
    .toString()
    .padStart(3, '0')}`
}

const INLINE_TAG_LINE = /^(.+?)\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/

interface InlineTagWord {
  text: string
  start: number
  end: number
}

interface ParsedInlineTagLine {
  lineTime: number
  words: InlineTagWord[]
}

const parseInlineTagLine = (line: string): ParsedInlineTagLine | null => {
  let rest = line
  let lineTime: number | null = null
  const leadMatch = rest.match(/^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/)
  if (leadMatch) {
    lineTime = parseInlineTagTime(leadMatch[1], leadMatch[2], leadMatch[3])
    rest = rest.slice(leadMatch[0].length)
  }
  const rawWords: { text: string; time: number }[] = []
  while (rest.length) {
    const match = rest.match(INLINE_TAG_LINE)
    if (!match) return null
    rawWords.push({ text: match[1], time: parseInlineTagTime(match[2], match[3], match[4]) })
    rest = rest.slice(match[0].length)
  }
  if (!rawWords.length) return null
  const words: InlineTagWord[] = rawWords.map((word, index) => {
    if (lineTime != null) {
      const start = index === 0 ? lineTime : rawWords[index - 1].time
      return { text: word.text, start, end: Math.max(word.time, start + 30) }
    }
    const start = word.time
    const end = index + 1 < rawWords.length ? rawWords[index + 1].time : word.time + 500
    return { text: word.text, start, end: Math.max(end, start + 30) }
  })
  return { lineTime: lineTime ?? rawWords[0].time, words }
}

const convertInlineTagLyric = (lyric: string): { lyric: string; lxlyric: string } | null => {
  const rawLines = lyric.split(/\r\n|\n|\r/)
  const parsed = rawLines.map((line) => (line.trim() ? parseInlineTagLine(line) : null))
  if (!parsed.some(Boolean)) return null

  interface LyricEntry {
    isConverted: boolean
    time: number | null
    text: string
    lrc: string
    lx: string | null
  }
  const entries: LyricEntry[] = []
  rawLines.forEach((line, i) => {
    const parsedLine = parsed[i]
    if (!parsedLine) {
      if (!line.trim()) return
      const trimmed = line.trim()
      const tagMatch = trimmed.match(/^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/)
      entries.push({
        isConverted: false,
        time: tagMatch ? parseInlineTagTime(tagMatch[1], tagMatch[2], tagMatch[3]) : null,
        text: trimmed.replace(/^\[[^\]]*\]/, '').trim(),
        lrc: line,
        lx: null,
      })
      return
    }
    const { lineTime, words } = parsedLine
    const lineTag = `[${formatLxTime(lineTime)}]`
    const text = words.map((word) => word.text).join('')
    const wordSeg = words
      .map(
        (word) =>
          `<${Math.max(word.start - lineTime, 0)},${Math.max(30, word.end - word.start)}>${word.text}`
      )
      .join('')
    entries.push({
      isConverted: true,
      time: lineTime,
      text,
      lrc: `${lineTag}${text}`,
      lx: `${lineTag}${wordSeg}`,
    })
  })

  const norm = (text: string) => text.replace(/\s+/g, '')
  const convertedEntries = entries.filter((entry) => entry.isConverted)
  const lrcLines: string[] = []
  const lxLines: string[] = []
  const keptConverted: { time: number; text: string }[] = []
  for (const entry of entries) {
    if (entry.isConverted) {
      const duplicated = keptConverted.some(
        (kept) =>
          Math.abs(kept.time - (entry.time ?? 0)) <= 2000 && norm(kept.text) === norm(entry.text)
      )
      if (duplicated) continue
      keptConverted.push({ time: entry.time ?? 0, text: entry.text })
      lrcLines.push(entry.lrc)
      lxLines.push(entry.lx ?? '')
    } else {
      const rawTime = entry.time
      const duplicated =
        rawTime != null &&
        convertedEntries.some(
          (converted) =>
            converted.time != null &&
            Math.abs(converted.time - rawTime) <= 2000 &&
            norm(converted.text) === norm(entry.text)
        )
      if (duplicated) continue
      lrcLines.push(entry.lrc)
    }
  }
  return { lyric: lrcLines.join('\n'), lxlyric: lxLines.join('\n') }
}

const getMusicFileLyric = async (
  filePath: string
): Promise<{ lyric: string; lxlyric?: string } | null> => {
  const lyric = await readLyric(filePath).catch((err) => {
    console.log('[LOCAL][lyric] read_failed:', filePath, err instanceof Error ? err.message : err)
    return null
  })
  if (!lyric) {
    return null
  }

  const converted = convertInlineTagLyric(lyric)
  if (converted) {
    return converted
  }
  return { lyric }
}
export const getLyricInfo = async ({
  musicInfo,
  isRefresh,
  skipFileLyric,
  onToggleSource = () => {},
}: {
  musicInfo: LX.Music.MusicInfoLocal
  skipFileLyric?: boolean
  isRefresh: boolean
  onToggleSource?: (musicInfo?: LX.Music.MusicInfoOnline) => void
}): Promise<LX.Player.LyricInfo> => {
  const isWebDAVMusic = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
  console.log(
    `[LOCAL][lyric] start id=${musicInfo.id} filePath=${musicInfo.meta.filePath} webdav=${isWebDAVMusic} refresh=${isRefresh} skipFileLyric=${!!skipFileLyric}`
  )

  if (!isRefresh && !skipFileLyric) {
    if (isWebDAVMusic) {
      const playerLyricInfo = await getPlayerLyric(musicInfo)
      if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
        return buildLyricInfo(playerLyricInfo)
      }

      const lyricInfo = await getCachedLyricInfo(musicInfo)
      if (lyricInfo?.lyric) {
        return buildLyricInfo(lyricInfo)
      }

      try {
        return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(
          ({ lyricInfo, isFromCache }) => {
            if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
            return buildLyricInfo(lyricInfo)
          }
        )
      } catch (err) {
        webDAVLog?.warn('getLyricInfo: WebDAV music online lyric fetch failed', { err })
      }

      onToggleSource()
      return getOtherSourceByLocal(musicInfo, async (otherSource) => {
        return getOnlineOtherSourceLyricInfo({
          musicInfos: [...otherSource],
          onToggleSource,
          isRefresh,
        }).then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
          void saveLyric(musicInfo, lyricInfo)
          if (!isFromCache) void saveLyric(targetMusicInfo, lyricInfo)
          return buildLyricInfo(lyricInfo)
        })
      })
    }

    const playerLyricInfo = await getPlayerLyric(musicInfo)
    if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
      return buildLyricInfo(playerLyricInfo)
    }

    const rawlrcInfo = await getMusicFileLyric(musicInfo.meta.filePath)
    if (rawlrcInfo) {
      return buildLyricInfo(rawlrcInfo)
    }

    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo?.lyric) {
      return buildLyricInfo(lyricInfo)
    }
  }

  console.log('[LOCAL][lyric] route=online_match action=search_by_tag')
  try {
    return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(
      ({ lyricInfo, isFromCache }) => {
        console.log(`[LOCAL][lyric] route=online_match result=hit cache=${isFromCache}`)
        if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
        return buildLyricInfo(lyricInfo)
      }
    )
  } catch (err) {
    console.log(
      `[LOCAL][lyric] route=online_match result=miss reason=${err instanceof Error ? err.message : String(err)}`
    )
  }

  console.log('[LOCAL][lyric] route=toggle_source action=search_cross_platform')
  onToggleSource()
  return getOtherSourceByLocal(musicInfo, async (otherSource) => {
    return getOnlineOtherSourceLyricInfo({
      musicInfos: [...otherSource],
      onToggleSource,
      isRefresh,
    }).then(async ({ lyricInfo, musicInfo: targetMusicInfo, isFromCache }) => {
      void saveLyric(musicInfo, lyricInfo)

      if (isFromCache) return buildLyricInfo(lyricInfo)
      void saveLyric(targetMusicInfo, lyricInfo)

      return buildLyricInfo(lyricInfo)
    })
  })
}
