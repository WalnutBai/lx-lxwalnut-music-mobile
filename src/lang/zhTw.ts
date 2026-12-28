import { getLocale } from './i18n'
import { zhTwAutoMap } from './zhTwAutoMap'

interface TrieNode {
  children?: Map<string, TrieNode>
  value?: string
}

let trie: TrieNode | null = null
const cache = new Map<string, string>()
const hasHan = /[\u4e00-\u9fff]/

const buildTrie = () => {
  const root: TrieNode = {}
  for (const [key, value] of Object.entries(zhTwAutoMap)) {
    let node = root
    for (let i = 0; i < key.length; i++) {
      const ch = key[i]
      if (!node.children) node.children = new Map()
      let next = node.children.get(ch)
      if (!next) {
        next = {}
        node.children.set(ch, next)
      }
      node = next
    }
    node.value = value
  }
  return root
}

export const localizeZhTw = (text: string): string => {
  if (!text || getLocale() !== 'zh_tw' || !hasHan.test(text)) return text
  const cached = cache.get(text)
  if (cached !== undefined) return cached

  if (!trie) trie = buildTrie()
  let out = ''
  let i = 0
  while (i < text.length) {
    let node = trie
    let j = i
    let matchedValue: string | undefined
    let matchedEnd = i
    while (j < text.length && node.children) {
      const next = node.children.get(text[j])
      if (!next) break
      node = next
      j++
      if (node.value !== undefined) {
        matchedValue = node.value
        matchedEnd = j
      }
    }
    if (matchedValue !== undefined) {
      out += matchedValue
      i = matchedEnd
    } else {
      out += text[i]
      i++
    }
  }

  if (cache.size > 3000) cache.clear()
  cache.set(text, out)
  return out
}
