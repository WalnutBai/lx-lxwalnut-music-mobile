import { saveLyric, saveMusicUrl, getPlayerLyric } from '@/utils/data'
import { updateListMusics } from '@/core/list'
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
import { stat, existsFile, mkdir, writeFile } from '@/utils/fs'
import { requestStoragePermission } from '@/utils/tools'
import { searchMusic } from '@/utils/musicSdk'
import { toNewMusicInfo } from '@/utils'
import settingState from '@/store/setting/state'
import RNFetchBlob from 'rn-fetch-blob'
import { btoa } from 'react-native-quick-base64'
import playerState from '@/store/player/state'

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

const downloadWebDAVMusic = async (musicInfo: LX.WebDAV.MusicInfo): Promise<string> => {
  const module = await loadWebDAVModule()
  const { getWebDAVDownloadUrl, updateWebDAVMusicMeta } = module
  const { downloadFile } = await import('@/utils/fs')
  const { readMetadata } = await import('@/utils/localMediaMetadata')

  const hasPermission = await requestStoragePermission()
  if (!hasPermission) {
    throw new Error('没有存储权限，无法下载音乐')
  }

  const downloadUrl = await getWebDAVDownloadUrl(musicInfo)

  const downloadDir =
    settingState.setting['download.path'] || RNFetchBlob.fs.dirs.MusicDir + '/LX-X Music'

  const fileName = musicInfo.meta.fileName

  let filePath = `${downloadDir}/${fileName}`

  if (downloadPromises.has(filePath)) {
    return downloadPromises.get(filePath)!
  }

  if (await existsFile(filePath)) {
    return filePath
  }

  const downloadPromise = (async () => {
    try {
      await mkdir(downloadDir)

      const username = settingState.setting['sync.webdav.username']
      const password = settingState.setting['sync.webdav.password']
      const headers: Record<string, string> = {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 10; Pixel 3) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/79.0.3945.79 Mobile Safari/537.36',
      }
      if (username && password) {
        headers['Authorization'] = 'Basic ' + btoa(`${username}:${password}`)
      }

      await downloadFile(downloadUrl, filePath, { headers }).promise

      const fileMetadata = await readMetadata(filePath).catch(() => null)

      const updates: Record<string, any> = { filePath }

      if (fileMetadata) {
        if (fileMetadata.albumName) {
          updates.albumName = fileMetadata.albumName
        }
        if (fileMetadata.name && !musicInfo.name) {
          updates.name = fileMetadata.name
        }
        if (fileMetadata.singer && !musicInfo.singer) {
          updates.singer = fileMetadata.singer
        }
      }

      await updateWebDAVMusicMeta(musicInfo.id, updates)

      await readEmbeddedCoverAndSave(musicInfo, filePath, updateWebDAVMusicMeta)

      if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
        const playerAction = await import('@/store/player/action')
        const updatedMusicInfo = { ...playerState.playMusicInfo.musicInfo }
        if (updatedMusicInfo && updatedMusicInfo.meta) {
          updatedMusicInfo.meta.filePath = filePath
        }
        playerAction.default.setPlayMusicInfo(
          playerState.playMusicInfo.listId,
          updatedMusicInfo,
          playerState.playMusicInfo.isTempPlay
        )
      }

      return filePath
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      const errorStack = error instanceof Error ? error.stack : ''
      webDAVLog?.error('downloadWebDAVMusic: error occurred', {
        message: errorMessage,
        stack: errorStack,
        errorType: error?.constructor?.name,
        errorString: String(error),
      })
      throw error
    } finally {
      downloadPromises.delete(filePath)
    }
  })()

  downloadPromises.set(filePath, downloadPromise)
  return downloadPromise
}

const downloadPromises = new Map<string, Promise<string>>()

const readEmbeddedCoverAndSave = async (
  musicInfo: LX.WebDAV.MusicInfo,
  filePath: string,
  updateWebDAVMetaFn: typeof import('@/core/webdavMusic/drive').updateWebDAVMusicMeta
) => {
  try {
    const picPath = await readPic(filePath)
    if (picPath) {
      const updatedPicUrl = picPath.startsWith('/') ? `file://${picPath}` : picPath
      await updateWebDAVMetaFn(musicInfo.id, { picUrl: updatedPicUrl })

      if (playerState.playMusicInfo.musicInfo?.id === musicInfo.id) {
        global.app_event.picUpdated()
      }
    }
  } catch (error) {
    webDAVLog?.warn('readEmbeddedCoverAndSave: failed to read embedded cover', { error })
  }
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
  // WebDAV 直链流式播放：始终返回 HTTP URL，不受 isRefresh 影响
  const isWebDAV = 'webdav' in musicInfo.meta && (musicInfo.meta as any).webdav === true
  if (isWebDAV) {
    const module = await loadWebDAVModule()
    const streamUrl = await module.getWebDAVDownloadUrl(musicInfo as LX.WebDAV.MusicInfo)
    return streamUrl
  }

  if (!isRefresh) {
    const path = await getLocalFilePath(musicInfo)
    if (path) return path
  }

  try {
    return await getOnlineOtherSourceMusicUrlByLocal(musicInfo, isRefresh).then(
      ({ url, quality, isFromCache }) => {
        if (!isFromCache) void saveMusicUrl(musicInfo, quality, url)
        return url
      }
    )
  } catch {}

  if (!allowToggleSource) throw new Error('failed')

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

  if (!isRefresh && !skipFilePic) {
    if (isWebDAVMusic) {
      // 流式播放模式：不读取本地文件，直接使用已缓存的 picUrl
      if (musicInfo.meta.picUrl) {
        return musicInfo.meta.picUrl
      }
      return ''
    }

    let pic = await readPic(musicInfo.meta.filePath).catch(() => null)
    if (pic) {
      if (pic.startsWith('/')) pic = `file://${pic}`
      return pic
    }

    // meta.picUrl 若指向 local-media-covers 下的缓存文件，则也是 readPic 自动生成的临时缓存，
    // 可能已经失效；不再回退到它，避免把失效缓存路径传给 Image 组件导致 ENOENT。
    if (musicInfo.meta.picUrl && !musicInfo.meta.picUrl.includes('local-media-covers'))
      return musicInfo.meta.picUrl
  }

  if (isWebDAVMusic) {
    return ''
  }

  try {
    const result = await getOnlineOtherSourcePicByLocal(musicInfo)
    return result.url
  } catch (err) {
    webDAVLog?.warn('getPicUrl: getOnlineOtherSourcePicByLocal failed', { err })
  }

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

// 「词后置时间标签」格式转换：啦[00:04.502]啦[00:04.691]... → lx 逐字格式 + 标准 lrc。
// 来源标签按标准 lrc 口径解析（1~2 位小数按十分/百分位补齐），输出统一 3 位毫秒 ——
// 3 位小数下 lyricWord.ts 与 lrc-file-parser 的 parseInt 直读都是正确毫秒，两端解析一致。
const parseInlineTagTime = (minutes: string, seconds: string, fraction = ''): number => {
  const ms = fraction ? Number(fraction.padEnd(3, '0')) : 0
  return Number(minutes) * 60000 + Number(seconds) * 1000 + ms
}

const formatLxTime = (time: number): string => {
  const minutes = Math.floor(time / 60000).toString().padStart(2, '0')
  const seconds = Math.floor((time % 60000) / 1000).toString().padStart(2, '0')
  return `${minutes}:${seconds}.${Math.floor(time % 1000).toString().padStart(3, '0')}`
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

// 解析一行「词后置时间标签」歌词。实测两种形态：
// ① 带行首标签（踏浪.lrc）：[行时间]词1[词1止]词2[词2止]... —— 每个词的标签 = 该词结束时刻，
//    行首标签 = 首词起点，行尾词的标签恒等于下一行的行首标签（逐行验证吻合）。
// ② 无行首标签：词1[词1起]词2[词2起]... —— 标签 = 词的起始时刻，末词时长兜底 500ms。
// ⚠️ 行首标签必须剥离，否则会粘进首词文本，转换后每行变成双时间标签，
// lrc-file-parser 对多时间标签行按每个时间各注册一次 → 每行显示两次（相邻重复行）。
const parseInlineTagLine = (line: string): ParsedInlineTagLine | null => {
  let rest = line
  let lineTime: number | null = null
  const leadMatch = rest.match(/^\[(\d{1,3}):(\d{1,2})(?:\.(\d{1,3}))?\]/)
  if (leadMatch) {
    lineTime = parseInlineTagTime(leadMatch[1], leadMatch[2], leadMatch[3])
    rest = rest.slice(leadMatch[0].length)
  }
  const rawWords: { text: string, time: number }[] = []
  while (rest.length) {
    const match = rest.match(INLINE_TAG_LINE)
    if (!match) return null
    rawWords.push({ text: match[1], time: parseInlineTagTime(match[2], match[3], match[4]) })
    rest = rest.slice(match[0].length)
  }
  if (!rawWords.length) return null
  const words: InlineTagWord[] = rawWords.map((word, idx) => {
    if (lineTime != null) {
      const start = idx === 0 ? lineTime : rawWords[idx - 1].time
      return { text: word.text, start, end: Math.max(word.time, start + 30) }
    }
    const start = word.time
    const end = idx + 1 < rawWords.length ? rawWords[idx + 1].time : word.time + 500
    return { text: word.text, start, end: Math.max(end, start + 30) }
  })
  return { lineTime: lineTime ?? rawWords[0].time, words }
}

const convertInlineTagLyric = (lyric: string): { lyric: string, lxlyric: string } | null => {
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
      // 未命中格式的行原样保留；提取行首时间标签与文本用于查重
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
    // ⚠️ lx 逐字格式的词时刻是「行内相对时刻」（行首=0，见 wy/lyric.js:103 的
    // `parseInt(result[1]) - startMsTime` 与 LyricWord.tsx 渲染层 `+ lineTime` 换算），
    // 必须用词绝对时刻 - 行时间，否则渲染层再加一次行时间会把词时间轴整体翻倍。
    const wordSeg = words
      .map(
        (word) =>
          `<${Math.max(word.start - lineTime, 0)},${Math.max(30, word.end - word.start)}>${word.text}`
      )
      .join('')
    entries.push({ isConverted: true, time: lineTime, text, lrc: `${lineTag}${text}`, lx: `${lineTag}${wordSeg}` })
  })

  // 查重：双格式歌词文件（同一行内容既有普通 lrc 行、又有词后置标签行）转换后会出现相邻重复行。
  // 策略：文本相同（去空白比对）且时间接近（≤2000ms）时，保留转换行、丢弃原始行——
  // 转换行与逐字行时间严格一致，保留它逐字配对才能生效。
  const norm = (text: string) => text.replace(/\s+/g, '')
  const convertedEntries = entries.filter((entry) => entry.isConverted)
  const lrcLines: string[] = []
  const lxLines: string[] = []
  const keptConverted: { time: number, text: string }[] = []
  for (const entry of entries) {
    if (entry.isConverted) {
      // 转换行彼此重复时保留首条
      const duplicated = keptConverted.some(
        (kept) => Math.abs(kept.time - (entry.time ?? 0)) <= 2000 && norm(kept.text) === norm(entry.text)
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

const getMusicFileLyric = async (filePath: string): Promise<{ lyric: string, lxlyric?: string } | null> => {
  const lyric = await readLyric(filePath).catch((err) => {
    console.log('[本地歌词] 读取失败:', filePath, err instanceof Error ? err.message : err)
    return null
  })
  if (!lyric) {
    return null
  }

  // 加强：识别「词后置时间标签」格式（词[00:04.502]词[00:04.691]...），
  // 转换为 lx 逐字格式喂给逐字渲染，同时产出标准 lrc 供普通渲染（方括号不再原样显示）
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

  if (!isRefresh && !skipFileLyric) {
    if (isWebDAVMusic) {
      // 流式播放模式：不读取本地文件，使用编辑歌词或缓存歌词
      const playerLyricInfo = await getPlayerLyric(musicInfo)
      if (playerLyricInfo?.lyric && playerLyricInfo.rawlrcInfo?.lyric !== playerLyricInfo.lyric) {
        return buildLyricInfo(playerLyricInfo)
      }

      const lyricInfo = await getCachedLyricInfo(musicInfo)
      if (lyricInfo?.lyric) {
        return buildLyricInfo(lyricInfo)
      }

      // 缓存也没有，在线获取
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
      // 「词后置时间标签」格式已在 getMusicFileLyric 内转换为 lx 逐字格式；
      // 其它普通 lrc / 内嵌文本仍只有一个纯文本字段，不带 lxlyric。
      return buildLyricInfo(rawlrcInfo)
    }

    const lyricInfo = await getCachedLyricInfo(musicInfo)
    if (lyricInfo?.lyric) {
      return buildLyricInfo(lyricInfo)
    }
  }

  try {
    return await getOnlineOtherSourceLyricByLocal(musicInfo, isRefresh).then(
      ({ lyricInfo, isFromCache }) => {
        if (!isFromCache) void saveLyric(musicInfo, lyricInfo)
        return buildLyricInfo(lyricInfo)
      }
    )
  } catch {}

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
