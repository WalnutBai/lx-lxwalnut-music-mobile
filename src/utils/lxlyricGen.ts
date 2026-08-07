// 本地逐字歌词（打轴）工具：纯函数，被打轴编辑器与导入逻辑复用。
// 产出的 lxlyric 格式与 plugins/lyric.ts 的 parseWordLyric 完全对齐：
//   [mm:ss.xxx]<startMs,durMs>字   （startTime/dur 相对行首偏移，单位毫秒）
// 同时产出对齐的行级 LRC，确保播放器逐字数组与行级歌词按序对齐。

export interface LyricLineInput {
  /** 行起始时间（毫秒），0 表示未设置 */
  time: number
  /** 去除了 LRC 时间标签的纯歌词文本 */
  text: string
}

const LRC_LINE_RE = /^\[(?:(\d+):(\d+)(?:[.:](\d+))?)\]\s*(.*)$/

/** 把歌词文本拆成逐行 {time, text}。支持含 LRC 时间标签（自动取时间）或纯文本（time=0）。 */
export const splitLyricLines = (text: string): LyricLineInput[] => {
  const normalized = text.replace(/\r\n/g, '\n')
  const blocks = normalized.split(/\n\n+/)
  const main = blocks[0] ?? ''
  return main.split('\n').map((raw) => {
    const m = raw.match(LRC_LINE_RE)
    if (m) {
      const min = parseInt(m[1])
      const sec = parseInt(m[2])
      const frac = m[3] ? m[3].padEnd(3, '0').slice(0, 3) : '0'
      const time = (min * 60 + sec) * 1000 + parseInt(frac)
      return { time, text: m[4] }
    }
    return { time: 0, text: raw.trim() }
  })
}

/** 解析已有的 lxlyric 串，还原为逐行 {time, text}（用于二次编辑）。 */
export const parseLxlyricLines = (lx: string): LyricLineInput[] => {
  const out: LyricLineInput[] = []
  for (const raw of lx.split(/\r\n|\n/)) {
    const m = raw.match(/^\[((\d+):(\d+)(?:\.(\d+))?)\]([\s\S]*)$/)
    if (!m) continue
    const time = (parseInt(m[2]) * 60 + parseInt(m[3])) * 1000 + (m[4] ? parseInt(m[4].padEnd(3, '0').slice(0, 3)) : 0)
    const text = m[5].replace(/<[^>]*>/g, '')
    out.push({ time, text })
  }
  return out
}

/**
 * 把文本切成逐字单元：
 * - CJK 字符：每字一单元
 * - 连续拉丁字母/数字：按词合并为一单元
 * - 空格：分隔单元（不占时长，但保留文本）
 * 其余字符（标点等）：各算一单元（占时长，保证显示完整）
 */
export const tokenizeLyric = (text: string): { text: string; isWord: boolean }[] => {
  const tokens: { text: string; isWord: boolean }[] = []
  const re = /(\s+|[A-Za-z0-9]+|[㐀-鿿豈-﫿]|\S)/g
  let mm: RegExpExecArray | null
  while ((mm = re.exec(text))) {
    const s = mm[0]
    if (/^\s+$/.test(s)) tokens.push({ text: s, isWord: false })
    else tokens.push({ text: s, isWord: true })
  }
  return tokens
}

const pad3 = (n: number) => String(Math.max(0, Math.floor(n))).padStart(3, '0')

/** 毫秒 → mm:ss.xxx（与逐字歌词时间标签格式一致） */
export const fmtTime = (ms: number): string => {
  const total = Math.max(0, Math.round(ms))
  const m = Math.floor(total / 60000)
  const s = Math.floor((total % 60000) / 1000)
  const f = total % 1000
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${pad3(f)}`
}

/**
 * 生成 LX 逐字歌词串。
 * 仅处理已设置时间（time>0）且有文本的行；未打轴的行被跳过（对应行降级为行级高亮）。
 * durationMs：歌曲总时长（毫秒），用于最后一行或缺失结束时间的行推算字时长。
 */
export const generateLxlyric = (lines: LyricLineInput[], durationMs: number): string => {
  const timed = lines
    .map((l, i) => ({ ...l, i }))
    .filter((l) => l.time > 0 && l.text.length > 0)
  if (!timed.length) return ''
  const out: string[] = []
  for (let k = 0; k < timed.length; k++) {
    const line = timed[k]
    const next = timed[k + 1]
    const end = next ? next.time : durationMs > line.time ? durationMs : line.time + 4000
    if (end <= line.time) continue
    const tokens = tokenizeLyric(line.text)
    const wordCount = tokens.filter((t) => t.isWord).length
    const gap = end - line.time
    const per = wordCount ? gap / wordCount : 0
    let acc = 0
    let wordStr = ''
    for (const tk of tokens) {
      if (!tk.isWord) {
        wordStr += `<0,0>${tk.text}`
        continue
      }
      const dur = Math.round(per)
      wordStr += `<${Math.round(acc)},${dur}>${tk.text}`
      acc += dur
    }
    out.push(`[${fmtTime(line.time)}]${wordStr}`)
  }
  return out.join('\n')
}

/** 由已打轴的行生成对齐的行级 LRC（与 lxlyric 行结构、顺序完全一致），保证播放器逐字与行级对齐。 */
export const generateLrc = (lines: LyricLineInput[]): string => {
  return lines
    .filter((l) => l.time > 0 && l.text.length > 0)
    .map((l) => `[${fmtTime(l.time)}]${l.text}`)
    .join('\n')
}
