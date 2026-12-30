import stMap from './chinese'
import tsMap from './t2s'

// simplified.split('').forEach((char, index) => {
//   stMap[char] = traditional[index]
//   // stMap.set(char, traditional[index])
//   // tsMap.set(traditional[index], char)
// })
// console.log(JSON.stringify(stMap))
//     result.push(tsMap.get(char) || char)
//   }

function tranditionalize(source) {
  let result = []
  for (const char of source) {
    result.push(stMap[char] || char)
  }
  return result.join('')
}

/**
 * 繁 -> 简（单字映射）。
 *
 * 用于 JOOX 等繁体音源：搜索结果、歌词都是繁体，需要转成简体再展示。
 *
 * 注意：tsMap 是 OpenCC t2s 生成的**单字**表，不含词组级歧义消解。
 * 「著/瞭/乾/鬆」这类一繁对多简的字在单字表里只保留最常用义项
 * （著->着 之外的「著名」会被误转），歌词里出现这类词时可能有个别字不准。
 * 这是刻意取舍：完整 OpenCC 词典体积过大，不适合塞进 RN 包体。
 */
function simplify(source) {
  if (typeof source !== 'string' || !source) return source ?? ''
  let result = []
  for (const char of source) {
    result.push(tsMap[char] || char)
  }
  return result.join('')
}

export { tranditionalize, simplify }
