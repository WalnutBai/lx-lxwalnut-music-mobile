import { httpFetch } from '../../request'
import { eapi } from './utils/crypto'
import { getLogFilter } from '@/utils/debugLog'

//   str = str.replace(/\r/g, '')

//       time = `<${parseInt(startTime + parseInt(start))},${end}>`
//       startTime = parseInt(startTime + parseInt(end))

//   lxlyric = decodeName(lxlyric)

const eapiRequest = (url, data) => {
  return httpFetch('https://interface3.music.163.com/eapi/song/lyric/v1', {
    method: 'post',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/60.0.3112.90 Safari/537.36',
      origin: 'https://music.163.com',
      // cookie: '',
    },
    form: eapi(url, data),
  })
}

const LYRIC_ALIGN_TOLERANCE_MS = 1500

const parseTools = {
  rxps: {
    info: /^{"/,
    lineTime: /^\[(\d+),\d+\]/,
    wordTime: /\(\d+,\d+,\d+\)/,
    wordTimeAll: /(\(\d+,\d+,\d+\))/g,
  },
  msFormat(timeMs) {
    if (Number.isNaN(timeMs)) return ''
    let ms = timeMs % 1000
    timeMs /= 1000
    let m = parseInt(timeMs / 60)
      .toString()
      .padStart(2, '0')
    timeMs %= 60
    let s = parseInt(timeMs).toString().padStart(2, '0')
    return `[${m}:${s}.${ms}]`
  },
  parseLyric(lines) {
    const lxlrcLines = []
    const lrcLines = []

    for (let line of lines) {
      line = line.trim()
      let result = this.rxps.lineTime.exec(line)
      if (!result) {
        if (line.startsWith('[offset')) {
          lxlrcLines.push(line)
          lrcLines.push(line)
        }
        continue
      }

      const startMsTime = parseInt(result[1])
      const startTimeStr = this.msFormat(startMsTime)
      if (!startTimeStr) continue

      let words = line.replace(this.rxps.lineTime, '')

      lrcLines.push(`${startTimeStr}${words.replace(this.rxps.wordTimeAll, '')}`)

      let times = words.match(this.rxps.wordTimeAll)
      if (!times) continue
      times = times.map((time) => {
        const result = /\((\d+),(\d+),\d+\)/.exec(time)
        return `<${Math.max(parseInt(result[1]) - startMsTime, 0)},${result[2]}>`
      })
      const wordArr = words.split(this.rxps.wordTime)
      wordArr.shift()
      const newWords = times.map((time, index) => `${time}${wordArr[index]}`).join('')
      lxlrcLines.push(`${startTimeStr}${newWords}`)
    }
    return {
      lyric: lrcLines.join('\n'),
      lxlyric: lxlrcLines.join('\n'),
    }
  },
  parseHeaderInfo(str) {
    str = str.trim()
    str = str.replace(/\r/g, '')
    if (!str) return null
    const lines = str.split('\n')
    return lines.map((line) => {
      if (!this.rxps.info.test(line)) return line
      try {
        const info = JSON.parse(line)
        const timeTag = this.msFormat(info.t)
        return timeTag ? `${timeTag}${info.c.map((t) => t.tx).join('')}` : ''
      } catch {
        return ''
      }
    })
  },
  getIntv(interval) {
    if (!interval) return 0
    let arr = interval.split(/:|\./)
    while (arr.length < 3) arr.unshift('0')
    const [h, m, s, ms] = arr.length > 3 ? arr : ['0', ...arr]
    return parseInt(h) * 3600000 + parseInt(m) * 60000 + parseInt(s) * 1000 + parseInt(ms)
  },
  getAlignOffset(mainLines, targetLines) {
    const count = Math.min(mainLines.length, targetLines.length)
    if (count < 4) return 0
    const deltas = []
    for (let index = 0; index < count; index++) {
      deltas.push(mainLines[index].time - targetLines[index].time)
    }
    const sorted = [...deltas].sort((a, b) => a - b)
    const median = sorted[Math.floor(sorted.length / 2)]
    if (Math.abs(median) < 200) return 0
    const consistent = deltas.filter((delta) => Math.abs(delta - median) <= 300).length
    return consistent >= deltas.length * 0.8 ? median : 0
  },
  alignLyric(lrc, targetlrc) {
    const parseTimedLines = (text) =>
      text
        .split(/\r\n|\n|\r/)
        .map((line) => {
          const result = /^\[([\d:.]+)\]/.exec(line)
          const text = result ? line.replace(/^\[[\d:.]+\]/, '').trim() : ''
          return result && text ? { tag: result[0], time: this.getIntv(result[1]), text } : null
        })
        .filter(Boolean)

    const mainLines = parseTimedLines(lrc)
    let targetLines = parseTimedLines(targetlrc).filter((line) => !/^[/／]+$/.test(line.text))
    if (!mainLines.length || !targetLines.length) {
      return { lyric: '', mainCount: mainLines.length, total: 0, matched: 0, offset: 0, head: [] }
    }

    const offset = this.getAlignOffset(mainLines, targetLines)
    if (offset) {
      targetLines = targetLines.map((line) => ({ ...line, time: line.time + offset }))
    }

    const matched = []
    let cursor = 0
    for (const targetLine of targetLines) {
      let matchIndex = -1
      let closestDelta = Infinity
      for (let index = cursor; index < mainLines.length; index++) {
        const delta = Math.abs(mainLines[index].time - targetLine.time)
        if (delta < closestDelta) {
          closestDelta = delta
          matchIndex = index
        }
        if (mainLines[index].time > targetLine.time && delta > closestDelta) break
      }
      if (matchIndex < 0 || closestDelta > LYRIC_ALIGN_TOLERANCE_MS) continue
      matched.push({ index: matchIndex, text: targetLine.text })
      cursor = matchIndex + 1
    }

    return {
      lyric: matched.map((pair) => `${mainLines[pair.index].tag}${pair.text}`).join('\n'),
      mainCount: mainLines.length,
      total: targetLines.length,
      matched: matched.length,
      offset,
      head: matched.slice(0, 5).map((pair) => ({
        tag: mainLines[pair.index].tag,
        main: mainLines[pair.index].text.slice(0, 24),
        trans: pair.text.slice(0, 24),
      })),
    }
  },
  logAlign(label, result) {
    if (!getLogFilter('lyric')) return
    console.log(
      `[LYRIC][align] wy ${label} | main=${result.mainCount} target=${result.total} offset=${result.offset}ms matched=${result.matched} dropped=${result.total - result.matched}`
    )
    console.log(`[LYRIC][align] wy ${label} head5=${JSON.stringify(result.head)}`)
  },
  fixTimeTag(lrc, targetlrc, label = '') {
    const result = this.alignLyric(lrc, targetlrc)
    if (label) this.logAlign(label, result)
    return result.lyric
  },
  joinHeaderInfo(text) {
    if (!text) return ''
    const lines = this.parseHeaderInfo(text)
    return lines ? lines.join('\n') : ''
  },
  pickBestTranslation(mainLyric, candidates) {
    let best = null
    for (const candidate of candidates) {
      if (!candidate.text) continue
      const result = this.alignLyric(mainLyric, candidate.text)
      if (!result.total) continue
      const score = result.matched / result.total
      if (!best || score > best.score) best = { label: candidate.label, score, result }
    }
    if (!best) return ''
    this.logAlign(best.label, best.result)
    if (getLogFilter('lyric')) {
      console.log(
        `[LYRIC][align] wy choose_translation_source=${best.label} score=${best.score.toFixed(2)}`
      )
    }
    return best.result.lyric
  },
  parse(ylrc, ytlrc, yrlrc, lrc, tlrc, rlrc) {
    const info = {
      lyric: '',
      tlyric: '',
      rlyric: '',
      lxlyric: '',
    }
    if (ylrc) {
      const lines = this.parseHeaderInfo(ylrc)
      if (lines) {
        const result = this.parseLyric(lines)
        info.tlyric = this.pickBestTranslation(result.lyric, [
          { label: 'ytlrc', text: this.joinHeaderInfo(ytlrc) },
          { label: 'tlrc', text: this.joinHeaderInfo(tlrc) },
        ])
        if (yrlrc || rlrc) {
          const parseTimedLines = (text) =>
            (this.parseHeaderInfo(text) ?? []).filter((line) => {
              return /^\[[\d:.]+\]/.test(line) && line.replace(/^\[[\d:.]+\]/, '').trim()
            })
          const yromaLines = parseTimedLines(yrlrc)
          const romaLines = parseTimedLines(rlrc)
          const romaSource = yromaLines.length >= romaLines.length ? yromaLines : romaLines
          const alignmentSource = lrc || result.lyric
          if (romaSource.length && alignmentSource) {
            info.rlyric = this.fixTimeTag(alignmentSource, romaSource.join('\n'), 'roma')
          }
        }

        const timeRxp = /^\[[\d:.]+\]/
        const headers = lines.filter((line) => line.trim() && !timeRxp.test(line)).join('\n')
        info.lyric = headers ? `${headers}\n${result.lyric}` : result.lyric
        info.lxlyric = result.lxlyric
        return info
      }
    }
    if (lrc) {
      const lines = this.parseHeaderInfo(lrc)
      if (lines) info.lyric = lines.join('\n')
    }
    if (tlrc && lrc) {
      const lines = this.parseHeaderInfo(tlrc)
      if (lines) info.tlyric = this.fixTimeTag(lrc, lines.join('\n'), 'tlrc')
    } else if (tlrc) {
      const lines = this.parseHeaderInfo(tlrc)
      if (lines) info.tlyric = lines.join('\n')
    }
    if (rlrc && lrc) {
      const lines = this.parseHeaderInfo(rlrc)
      if (lines) info.rlyric = this.fixTimeTag(lrc, lines.join('\n'), 'rlrc')
    } else if (rlrc) {
      const lines = this.parseHeaderInfo(rlrc)
      if (lines) info.rlyric = lines.join('\n')
    }

    return info
  },
}

// https://github.com/Binaryify/NeteaseCloudMusicApi/pull/1523/files

// https://github.com/lyswhut/lx-music-mobile/issues/370
const fixTimeLabel = (lrc, tlrc, romalrc) => {
  if (lrc) {
    let newLrc = lrc.replace(/\[(\d{2}:\d{2}):(\d{2})]/g, '[$1.$2]')
    let newTlrc = tlrc?.replace(/\[(\d{2}:\d{2}):(\d{2})]/g, '[$1.$2]') ?? tlrc
    if (newLrc != lrc || newTlrc != tlrc) {
      lrc = newLrc
      tlrc = newTlrc
      if (romalrc)
        romalrc = romalrc
          .replace(/\[(\d{2}:\d{2}):(\d{2,3})]/g, '[$1.$2]')
          .replace(/\[(\d{2}:\d{2}\.\d{2})0]/g, '[$1]')
    }
  }

  return { lrc, tlrc, romalrc }
}

// https://github.com/Binaryify/NeteaseCloudMusicApi/blob/master/module/lyric_new.js
const getLyricWithRetry = (songmid, retryNum = 0) => {
  const requestObj = eapiRequest('/api/song/lyric/v1', {
    id: songmid,
    cp: false,
    tv: 0,
    lv: 0,
    rv: 0,
    kv: 0,
    yv: 0,
    ytv: 0,
    yrv: 0,
  })

  const promise = new Promise((resolve, reject) => {
    const attempt = (num) => {
      requestObj.promise
        .then(({ body, statusCode }) => {
          if (statusCode !== 200 || body.code !== 200) {
            throw new Error('获取歌词响应码无效')
          }

          if (body?.lrc?.lyric) {
            if (getLogFilter('lyric')) {
              const size = (value) => (value ? String(value).length : 0)
              console.log(
                `[LYRIC][align] wy payload | lrc=${size(body.lrc?.lyric)} tlyric=${size(body.tlyric?.lyric)} yrc=${size(body.yrc?.lyric)} ytlrc=${size(body.ytlrc?.lyric)} romalrc=${size(body.romalrc?.lyric)} yromalrc=${size(body.yromalrc?.lyric)}`
              )
            }
            const fixed = fixTimeLabel(body.lrc.lyric, body.tlyric?.lyric, body.romalrc?.lyric)
            const info = parseTools.parse(
              body.yrc?.lyric,
              body.ytlrc?.lyric,
              body.yromalrc?.lyric,
              fixed.lrc,
              fixed.tlrc,
              fixed.romalrc
            )
            resolve(info)
          } else {
            if (getLogFilter('lyric')) {
              console.log(
                `[LYRIC][parse] wy empty_lyric | nolyric=${body?.nolyric ?? '-'} uncollected=${body?.uncollected ?? '-'} lrcCode=${body?.lrc?.code ?? '-'} keys=${Object.keys(body ?? {}).join('|')}`
              )
            }
            resolve({ lyric: '', tlyric: '', rlyric: '', lxlyric: '' })
          }
        })
        .catch((error) => {
          if (num >= 2) {
            console.error(
              `[LYRIC][parse] wy get_lyric_failed max_retries_reached: ${songmid}`,
              error
            )
            reject(new Error('Get lyric failed'))
          } else {
            console.log(`[LYRIC][parse] wy get_lyric_failed, retry_in_200ms attempt=${num + 2}...`)
            setTimeout(() => {
              const nextRequest = eapiRequest('/api/song/lyric/v1', {
                id: songmid,
                cp: false,
                tv: 0,
                lv: 0,
                rv: 0,
                kv: 0,
                yv: 0,
                ytv: 0,
                yrv: 0,
              })
              requestObj.promise = nextRequest.promise
              requestObj.cancelHttp = nextRequest.cancelHttp
              attempt(num + 1)
            }, 200)
          }
        })
    }

    attempt(0)
  })

  return {
    promise,
    cancelHttp: requestObj.cancelHttp,
  }
}

export default (songmid) => {
  return getLyricWithRetry(songmid)
}
