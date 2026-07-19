// QQ 音乐 QRC -> LX 歌词格式解析（移植自 API/lx-music-api-server/modules/lyric/tx.py ParseTools）
// QRC 原始行示例：[12345,0]告(12345,368)白(12713,...)/(...)...
// 转换为 LX 逐字格式：[00:12.345]<0,368>告<368,368>白...

const lineTimeRe = /^\[(\d+),\d+\]/
const lineTime2Re = /^\[([\d:.]+)\]/
const wordTimeRe = /\(\d+,\d+\)/g
const wordTimeAllRe = /(\(\d+,\d+\))/g
const timePairRe = /\((\d+),(\d+)\)/

const msFormat = (timeMs) => {
  const ms = timeMs % 1000
  timeMs = Math.floor(timeMs / 1000)
  const m = String(Math.floor(timeMs / 60)).padStart(2, '0')
  const s = String(timeMs % 60).padStart(2, '0')
  return `[${m}:${s}.${String(ms).padStart(3, '0')}]`
}

const removeTag = (str) => str.replace(/^[\S\s]*?LyricContent="/, '').replace(/"\/>[\S\s]*?$/, '')

// 把一行 QRC 解析为主歌词 + 逐字歌词（chase）
export const parseLyric = (lrc) => {
  lrc = lrc.replace(/\r/g, '').trim()
  if (!lrc) return { lyric: '', lxlyric: '' }
  const lines = lrc.split('\n')
  const lxlrcLines = []
  const lrcLines = []
  for (let line of lines) {
    line = line.trim()
    const result = line.match(lineTimeRe)
    if (!result) {
      if (line.startsWith('[offset')) {
        lxlrcLines.push(line)
        lrcLines.push(line)
      }
      if (line.match(lineTime2Re)) {
        lrcLines.push(line)
      }
      continue
    }
    const startMsTime = parseInt(result[1], 10)
    const startTimeStr = msFormat(startMsTime)
    if (!startTimeStr) continue

    const words = line.replace(lineTimeRe, '')
    lrcLines.push(`${startTimeStr}${words.replace(wordTimeAllRe, '')}`)

    const times = words.match(wordTimeAllRe)
    if (!times) continue
    const formatted = times.map((time) => {
      const m = time.match(timePairRe)
      return `<${Math.max(parseInt(m[1], 10) - startMsTime, 0)},${m[2]}>`
    })
    // 注意：re.split 无捕获组时丢弃分隔符（JS 也用无组正则）
    const wordArr = words.split(/\(\d+,\d+\)/)
    let newWords = ''
    for (let index = 0; index < formatted.length; index++) {
      newWords += formatted[index] + (wordArr[index] ?? '')
    }
    lxlrcLines.push(`${startTimeStr}${newWords}`)
  }
  return { lyric: lrcLines.join('\n'), lxlyric: lxlrcLines.join('\n') }
}

// 罗马音（roma）行解析：只取时间标签 + 去时间对
export const parseRlyric = (lrc) => {
  lrc = lrc.replace(/\r/g, '').trim()
  if (!lrc) return ''
  const lines = lrc.split('\n')
  const lrcLines = []
  for (let line of lines) {
    line = line.trim()
    const result = line.match(lineTimeRe)
    if (!result) continue
    const startMsTime = parseInt(result[1], 10)
    const startTimeStr = msFormat(startMsTime)
    if (!startTimeStr) continue
    const words = line.replace(lineTimeRe, '')
    lrcLines.push(`${startTimeStr}${words.replace(wordTimeAllRe, '')}`)
  }
  return lrcLines.join('\n')
}

const getIntv = (interval) => {
  if (!interval) return 0
  if (!interval.includes('.')) interval += '.0'
  const arr = interval.split(/:|\./)
  while (arr.length < 3) arr.unshift('0')
  const [m, s, ms] = arr
  return parseInt(m, 10) * 3600000 + parseInt(s, 10) * 1000 + parseInt(ms, 10)
}

// 把罗马音时间标签对齐到主歌词最近的时间点
export const fixRlrcTimeTag = (rlrc, lrc) => {
  const rlrcLines = rlrc.split('\n')
  const lrcLines = lrc.split('\n')
  const newLrc = []
  for (let line of rlrcLines) {
    const result = line.match(lineTime2Re)
    if (!result) continue
    const words = line.replace(lineTime2Re, '')
    if (!words.trim()) continue
    const t1 = getIntv(result[1])
    while (lrcLines.length) {
      const lrcLine = lrcLines.shift()
      const lrcLineResult = lrcLine.match(lineTime2Re)
      if (!lrcLineResult) continue
      const t2 = getIntv(lrcLineResult[1])
      if (Math.abs(t1 - t2) < 100) {
        newLrc.push(line.replace(lineTime2Re, lrcLineResult[0]))
        break
      }
    }
  }
  return newLrc.join('\n')
}

// 把翻译时间标签对齐到主歌词最近的时间点
export const fixTlrcTimeTag = (tlrc, lrc) => {
  const tlrcLines = tlrc.split('\n')
  const lrcLines = lrc.split('\n')
  const newLrc = []
  for (let line of tlrcLines) {
    const result = line.match(lineTime2Re)
    if (!result) continue
    const words = line.replace(lineTime2Re, '')
    if (!words.trim()) continue
    let time = result[1]
    if (time.includes('.')) {
      time += '0'.repeat(3 - time.split('.')[1].length)
    }
    const t1 = getIntv(time)
    while (lrcLines.length) {
      const lrcLine = lrcLines.shift()
      const lrcLineResult = lrcLine.match(lineTime2Re)
      if (!lrcLineResult) continue
      const t2 = getIntv(lrcLineResult[1])
      if (Math.abs(t1 - t2) < 100) {
        newLrc.push(line.replace(lineTime2Re, lrcLineResult[0]))
        break
      }
    }
  }
  return newLrc.join('\n')
}

// 统一解析入口：主歌词(lrc) + 翻译(tlrc) + 罗马音(rlrc)
export const parse = (lrc, tlrc = '', rlrc = '') => {
  const info = { lyric: '', trans: '', roma: '', chase: '' }
  if (lrc) {
    const parsed = parseLyric(removeTag(lrc))
    info.lyric = parsed.lyric
    info.chase = parsed.lxlyric
  }
  if (rlrc) {
    info.roma = fixRlrcTimeTag(parseRlyric(removeTag(rlrc)), info.lyric)
  }
  if (tlrc) {
    info.trans = fixTlrcTimeTag(tlrc, info.lyric)
  }
  return info
}

export default parse
