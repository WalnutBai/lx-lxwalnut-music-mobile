import { httpFetch } from '@/utils/request'

export type BoardSourceId = 'tx' | 'wy' | 'kw' | 'kg' | 'mg'

type CoverMap = Map<string, string>

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const fetchTx = async (): Promise<CoverMap> => {
  const { body }: { body: any } = await httpFetch(
    'https://c.y.qq.com/v8/fcg-bin/fcg_myqq_toplist.fcg?g_tk=1928093487&inCharset=utf-8&outCharset=utf-8&notice=0&format=json&uin=0&needNewCode=1&platform=h5'
  ).promise
  const map: CoverMap = new Map()
  for (const board of body?.data?.topList ?? []) {
    if (board.id != null && board.picUrl) map.set(String(board.id), board.picUrl)
  }
  return map
}

const fetchWy = async (): Promise<CoverMap> => {
  const { body }: { body: any } = await httpFetch('https://music.163.com/api/toplist', {
    headers: { 'User-Agent': BROWSER_UA },
  }).promise
  const map: CoverMap = new Map()
  for (const board of body?.list ?? []) {
    if (board.id != null && board.coverImgUrl) map.set(String(board.id), board.coverImgUrl)
  }
  return map
}

const fetchKw = async (): Promise<CoverMap> => {
  const { body }: { body: any } = await httpFetch(
    'http://qukudata.kuwo.cn/q.k?op=query&cont=tree&node=2&pn=0&rn=1000&fmt=json&level=2',
    { headers: { 'User-Agent': BROWSER_UA } }
  ).promise
  const map: CoverMap = new Map()
  const walk = (nodes: any) => {
    for (const node of nodes ?? []) {
      if (String(node.source) === '1' && node.sourceid != null && node.pic) {
        map.set(String(node.sourceid), node.pic)
      }
      if (node.child) walk(node.child)
    }
  }
  walk(body?.child)
  return map
}

const fetchKg = async (): Promise<CoverMap> => {
  const { body }: { body: any } = await httpFetch(
    'http://mobilecdnbj.kugou.com/api/v5/rank/list?version=9108&plat=0&showtype=2&parentid=0&apiver=6&area_code=1&withsong=1'
  ).promise
  const map: CoverMap = new Map()
  for (const board of body?.data?.info ?? []) {
    const cover = String(board.img_9 ?? board.imgurl ?? '').replace('{size}', '240')
    if (board.rankid != null && cover) map.set(String(board.rankid), cover)
  }
  return map
}

const fetchMg = async (): Promise<CoverMap> => {
  const { body }: { body: any } = await httpFetch(
    'https://app.c.nf.migu.cn/pc/bmw/rank/rank-index/v1.0',
    {
      headers: { Referer: 'https://app.c.nf.migu.cn/' },
    }
  ).promise
  const map: CoverMap = new Map()
  const walk = (node: any, depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 6) return
    if (node.rankId != null && node.imageUrl) map.set(String(node.rankId), node.imageUrl)
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const item of value) walk(item, depth + 1)
      } else if (value && typeof value === 'object') {
        walk(value, depth + 1)
      }
    }
  }
  walk(body?.data ?? body)
  return map
}

const FETCHERS: Record<BoardSourceId, () => Promise<CoverMap>> = {
  tx: fetchTx,
  wy: fetchWy,
  kw: fetchKw,
  kg: fetchKg,
  mg: fetchMg,
}

export const fetchBoardCovers = async (source: BoardSourceId): Promise<CoverMap> => {
  try {
    return await FETCHERS[source]()
  } catch {
    return new Map()
  }
}
