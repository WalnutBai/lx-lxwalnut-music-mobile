import { convertAbsoluteWordLyric, parseWordLyric } from '../lyricWord'

let passed = 0
let failed = 0

const assert = (condition: boolean, message: string) => {
  if (condition) {
    passed++
  } else {
    failed++
    console.error(`FAILED ${message}`)
  }
}

const mixedLyric = [
  "<03:03.324>Ain't <03:03.804>gonna <03:04.012>follow <03:04.208>these <03:04.404>footsteps <03:04.606>I'm <03:05.020>making <03:05.208>my <03:05.420>own<03:06.288>",
  '[03:03.324]不要亦步亦趋地跟随 我要一个人走',
  '<03:05.988>Only <03:06.460>way <03:06.660>I <03:06.856>know <03:07.052>how <03:07.260>to <03:07.448>escape<03:07.640>',
  '[03:05.988]这是我唯一知道的逃离方式',
].join('\n')

const converted = convertAbsoluteWordLyric(mixedLyric)
assert(converted != null, '混排逐字原文与普通翻译行仍应识别为逐字歌词')
assert(
  converted?.lyric ===
    "[03:03.324]Ain't gonna follow these footsteps I'm making my own\n[03:05.988]Only way I know how to escape",
  '主歌词应移除绝对时间标签并按原行聚合'
)
assert(
  converted?.tlyric ===
    '[03:03.324]不要亦步亦趋地跟随 我要一个人走\n[03:05.988]这是我唯一知道的逃离方式',
  '普通时间行应保留为翻译歌词'
)

const wordLines = converted ? parseWordLyric(converted.lxlyric) : []
assert(wordLines.length === 2, '应生成两行逐字时间数据')
assert(
  wordLines[0]?.words.map((word) => word.text).join('') ===
    "Ain't gonna follow these footsteps I'm making my own",
  '逐字数据不应包含尖括号时间标签'
)
assert(wordLines[0]?.words.at(-1)?.time === 868, '行末绝对时间标签应作为末字结束时间')
assert(wordLines[0]?.time === 183324, '逐字行应携带行首时间（供按时间与主歌词配对）')

assert(
  convertAbsoluteWordLyric('[03:03.324]普通逐行歌词\n[03:05.988]下一行') == null,
  '纯普通逐行歌词不得误判为逐字歌词'
)

global.__lyricWordTestResult = { passed, failed }
console.log(`lyric word conversion: ${passed} passed, ${failed} failed`)
