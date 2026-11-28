import settingState from '@/store/setting/state'
import { httpFetch } from '@/utils/request'
import { zzcSign } from '@/utils/musicSdk/tx/utils/crypto'
import {
  buildQQComm,
  createQQDevice,
  getQQQimei,
  parseQQCookieCredential,
  type QQDevice,
  type QQQimei,
} from '@/utils/musicSdk/tx/login'

const TX_VKEY_API = 'https://u.y.qq.com/cgi-bin/musicu.fcg'
const REQUEST_TIMEOUT_MS = 6000
const CACHE_TTL_MS = 10 * 60 * 1000

export interface TxEkeyResult {
  url: string
  ekey: string
}

interface TxEkeyCacheEntry {
  at: number
  value: TxEkeyResult | null
}

const cache = new Map<string, TxEkeyCacheEntry>()
const inflight = new Map<string, Promise<TxEkeyResult | null>>()

let device: QQDevice | null = null
let qimeiTask: Promise<QQQimei> | null = null

const trim = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const basenameOf = (url: string): string => {
  if (!url) return ''
  const queryIndex = url.indexOf('?')
  const path = queryIndex >= 0 ? url.substring(0, queryIndex) : url
  const slash = path.lastIndexOf('/')
  return slash >= 0 ? path.substring(slash + 1) : path
}

const extensionOfName = (name: string): string => {
  const index = name.lastIndexOf('.')
  return index >= 0 ? name.substring(index + 1).toLowerCase() : ''
}

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([
    promise,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), ms)
    }),
  ])

const getDevice = (): QQDevice => {
  if (!device) device = createQQDevice()
  return device
}

const getQimei = (target: QQDevice): Promise<QQQimei> => {
  if (!qimeiTask) {
    qimeiTask = getQQQimei(target).catch((error) => {
      qimeiTask = null
      throw error
    })
  }
  return qimeiTask
}

const buildFilenames = (url: string, songmid: string, ext: string): string[] => {
  const list: string[] = []
  const trackName = basenameOf(url)
  if (trackName) list.push(trackName)

  const prefix = ext === 'mgg' ? 'O8M' : ext === 'mflac' ? 'AIM' : ''
  if (prefix && songmid) {
    const name = `${prefix}${songmid}${songmid}.${ext}`
    if (!list.includes(name)) list.push(name)
  }
  return list
}

const pickEkey = (infos: unknown, trackName: string): { ekey: string; matched: boolean } | null => {
  if (!Array.isArray(infos)) return null
  let fallback: string | null = null
  for (const info of infos) {
    if (!info || typeof info !== 'object') continue
    const record = info as Record<string, unknown>
    const ekey = trim(record.ekey)
    if (!ekey || ekey.length < 32) continue
    const purl = trim(record.purl)
    const purlName = purl ? basenameOf(purl) : ''
    if (trackName && purlName && purlName === trackName) return { ekey, matched: true }
    if (!fallback) fallback = ekey
  }
  return fallback ? { ekey: fallback, matched: false } : null
}

const requestTxEkey = async (
  url: string,
  songmid: string,
  ext: string
): Promise<TxEkeyResult | null> => {
  const cookie = trim(settingState.setting['common.tx_cookie'])
  if (!cookie) return null
  const credential = parseQQCookieCredential(cookie)
  if (!credential || !credential.musicid || !credential.musickey) return null

  const target = getDevice()
  const qimei = (await withTimeout(getQimei(target), REQUEST_TIMEOUT_MS)) ?? { q16: '', q36: '' }

  const filenames = buildFilenames(url, songmid, ext)
  if (!filenames.length) return null

  const payload = {
    comm: buildQQComm(target, qimei, credential),
    req_0: {
      module: 'music.vkey.GetVkey',
      method: 'UrlGetVkey',
      param: {
        filename: filenames,
        guid: target.openUdid,
        songmid: filenames.map(() => songmid),
        songtype: filenames.map(() => 1),
        uin: String(credential.musicid),
        loginflag: 1,
        platform: '20',
      },
    },
  }

  const sign = await zzcSign(JSON.stringify(payload))
  const response = await withTimeout(
    httpFetch(TX_VKEY_API, {
      method: 'post',
      params: { sign, _: String(Date.now()) },
      body: payload,
    }).promise,
    REQUEST_TIMEOUT_MS
  )
  if (!response) return null

  const body = response.body as Record<string, any> | null
  if (!body || body.code !== 0) return null
  const node = body.req_0
  if (!node || node.code !== 0) return null

  const trackName = basenameOf(url)
  const picked = pickEkey(node.data?.midurlinfo, trackName)
  if (!picked) return null

  if (!picked.matched) {
    console.warn('[QMC] QQ ekey 已取到，但 purl 文件名与密文地址不一致，仍按同歌同档使用')
  }
  return { url, ekey: picked.ekey }
}

export const fetchTxEkey = async (url: string, songmid: string): Promise<TxEkeyResult | null> => {
  if (!url || !songmid) return null
  const trackName = basenameOf(url)
  const ext = extensionOfName(trackName)
  if (ext !== 'mflac' && ext !== 'mgg') return null

  const cacheKey = `tx|${songmid}|${trackName}`
  const cached = cache.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value

  const pending = inflight.get(cacheKey)
  if (pending) return pending

  const task = requestTxEkey(url, songmid, ext)
    .catch(() => null)
    .then((value) => {
      cache.set(cacheKey, { at: Date.now(), value })
      return value
    })
    .finally(() => {
      inflight.delete(cacheKey)
    })

  inflight.set(cacheKey, task)
  return task
}
