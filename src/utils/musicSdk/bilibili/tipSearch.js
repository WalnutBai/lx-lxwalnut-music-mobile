import { httpFetch } from '../../request'

// Bilibili search suggestions. Same rule as Q-music (android):
// GET s.search.bilibili.com/main/suggest -> result.tag[].value, dedup, first 10.
// Endpoint verified reachable 2026-12-02.
const HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36',
  referer: 'https://www.bilibili.com/',
  accept: '*/*',
}

const clean = (str) =>
  String(str ?? '')
    .replace(/<[^>]*>/g, '')
    .trim()

export default {
  requestObj: null,
  cancelTipSearch() {
    if (this.requestObj && this.requestObj.cancelHttp) this.requestObj.cancelHttp()
  },
  async search(str) {
    const keyword = clean(str)
    if (!keyword) return []
    this.cancelTipSearch()
    this.requestObj = httpFetch('https://s.search.bilibili.com/main/suggest', {
      headers: HEADERS,
      params: {
        term: keyword,
        main_ver: 'v1',
        highlight: '',
        func: 'suggest',
        suggest_type: 'accurate',
        sub_type: 'tag',
        tag_num: 10,
      },
    })
    const { body } = await this.requestObj.promise
    const data = typeof body === 'string' ? JSON.parse(body) : body
    if (data?.code != 0 || !Array.isArray(data?.result?.tag)) return []
    const words = data.result.tag.map((item) => clean(item?.value ?? item?.term)).filter(Boolean)
    return [...new Set(words)].slice(0, 10)
  },
}
