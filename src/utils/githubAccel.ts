import { getData, saveData } from '@/plugins/storage'
import {
  RELEASE_OWNER,
  RELEASE_REPO,
  RELEASE_BRANCH,
  storageDataPrefix,
} from '@/config/constant'
import { httpGet } from '@/utils/request'
import { log } from '@/utils/log'

const RAW_HOST = 'https://raw.githubusercontent.com'
const PROBE_PATH = 'publish/announcement.json'
const PROBE_TIMEOUT = 4000
const FETCH_TIMEOUT = 6000
const CACHE_MAX_AGE = 30 * 60 * 1000
const SCAN_REUSE_WINDOW = 60 * 1000
const MAX_META_TRIES = 3

export type AccelKind = 'direct' | 'proxy' | 'jsdelivr' | 'statically' | 'hostswap'

export type AccelSource = {
  id: string
  label: string
  kind: AccelKind
  base: string
}

export type AccelCandidate = AccelSource & {
  url: string
}

export type AccelProbeResult = {
  id: string
  label: string
  latency: number
}

type AccelCache = {
  sourceId: string
  latency: number
  at: number
}

const PROXY_HOSTS = [
  'gh-proxy.com',
  'gh.nxnow.top',
  'github.tbap.top',
  'ghproxy.imciel.com',
  'ghproxy.net',
  'github.dpik.top',
  'ghfast.top',
  'gh.llkk.cc',
  'gh-proxy.org',
  'ghproxy.cc',
  'ghps.cc',
  'gh.con.sh',
  'ghproxy.link',
  'gitproxy.click',
  'gh.xxooo.cf',
  'gh.6ie.xyz',
  'gh.9qw.xyz',
  'gh.pylas.xyz',
  'gh.arislee.com',
  'gh.imbee.icu',
  'gh.monlor.com',
  'gh-proxy.ygxz.in',
  'ghproxy.homeboyc.cn',
  'gh.jasonzeng.dev',
  'gh-proxy.qtad.xyz',
  'gh-proxy.itlym.eu.org',
  'hub.whtrys.space',
  'ghproxy.1888866.xyz',
  'gh.zhaoyc.xyz',
  'gh.7sdream.com',
]

const JSDELIVR_HOSTS = [
  'cdn.jsdelivr.net',
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
  'quantil.jsdelivr.net',
  'testingcf.jsdelivr.net',
  'cdn.jsdmirror.com',
  'jsdelivr.b-cdn.net',
  'jsd.onmicrosoft.cn',
  'jsd.cdn.zzko.cn',
  'jsd.cdn.wuzhu.de',
]

const STATICALLY_HOSTS = ['cdn.statically.io']

const HOSTSWAP_HOSTS = ['raw.githack.com', 'rawcdn.githack.com', 'raw.kkgithub.com']

const RAW_ONLY_PROXY_HOSTS = new Set([
  'gh.con.sh',
  'ghproxy.link',
  'ghps.cc',
  'gitproxy.click',
  'gh.nxnow.top',
])

export const ACCEL_SOURCES: AccelSource[] = [
  ...PROXY_HOSTS.map<AccelSource>((host) => ({
    id: host,
    label: host,
    kind: 'proxy',
    base: `https://${host}/`,
  })),
  ...JSDELIVR_HOSTS.map<AccelSource>((host) => ({
    id: host,
    label: host,
    kind: 'jsdelivr',
    base: `https://${host}`,
  })),
  ...STATICALLY_HOSTS.map<AccelSource>((host) => ({
    id: host,
    label: host,
    kind: 'statically',
    base: `https://${host}`,
  })),
  ...HOSTSWAP_HOSTS.map<AccelSource>((host) => ({
    id: host,
    label: host,
    kind: 'hostswap',
    base: `https://${host}`,
  })),
  { id: 'direct', label: 'direct', kind: 'direct', base: '' },
]

export const rawFileUrl = (path: string) =>
  `${RAW_HOST}/${RELEASE_OWNER}/${RELEASE_REPO}/${RELEASE_BRANCH}/${path}`

export const releaseAssetUrl = (tag: string, fileName: string) =>
  `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/download/v${tag}/${fileName}`

const parseRawUrl = (githubUrl: string) => {
  if (!githubUrl.startsWith(`${RAW_HOST}/`)) return null
  const [owner, repo, branch, ...rest] = githubUrl.slice(RAW_HOST.length + 1).split('/')
  if (!owner || !repo || !branch || !rest.length) return null
  return { owner, repo, branch, path: rest.join('/') }
}

const toAccelUrl = (source: AccelSource, githubUrl: string) => {
  if (source.kind === 'direct') return githubUrl
  if (source.kind === 'proxy') return `${source.base}${githubUrl}`

  const raw = parseRawUrl(githubUrl)
  if (!raw) return null
  switch (source.kind) {
    case 'jsdelivr':
      return `${source.base}/gh/${raw.owner}/${raw.repo}@${raw.branch}/${raw.path}`
    case 'statically':
      return `${source.base}/gh/${raw.owner}/${raw.repo}/${raw.branch}/${raw.path}`
    case 'hostswap':
      return `${source.base}/${raw.owner}/${raw.repo}/${raw.branch}/${raw.path}`
    default:
      return null
  }
}

export const buildCandidates = (githubUrl: string): AccelCandidate[] => {
  const isReleaseAsset = githubUrl.includes('/releases/download/')
  const candidates: AccelCandidate[] = []
  for (const source of ACCEL_SOURCES) {
    if (isReleaseAsset) {
      if (source.kind !== 'proxy' && source.kind !== 'direct') continue
      if (RAW_ONLY_PROXY_HOSTS.has(source.id)) continue
    }
    const url = toAccelUrl(source, githubUrl)
    if (url) candidates.push({ ...source, url })
  }
  return candidates
}

export const isGithubFileUrl = (url: string) => {
  const match = /^https?:\/\/([^/?#]+)(\/[^?#]*)?/i.exec(url)
  if (!match) return false
  const host = match[1].toLowerCase()
  const path = match[2] || ''
  if (
    host === 'raw.githubusercontent.com' ||
    host === 'objects.githubusercontent.com' ||
    host === 'gist.githubusercontent.com' ||
    host === 'codeload.github.com'
  ) {
    return true
  }
  if (host === 'github.com' || host === 'www.github.com') {
    return path.includes('/releases/download/') || path.includes('/archive/')
  }
  return false
}

const isJsonObject = (body: unknown) =>
  body != null && typeof body === 'object' && !Array.isArray(body)

const timedGet = (url: string, timeout: number) =>
  new Promise<{ body: unknown; latency: number }>((resolve, reject) => {
    const startedAt = Date.now()
    httpGet(url, { timeout, silent: true }, (err: any, resp: any, body: unknown) => {
      if (err) {
        reject(err)
        return
      }
      if (resp?.statusCode !== 200) {
        reject(new Error(`status ${resp?.statusCode}`))
        return
      }
      resolve({ body, latency: Date.now() - startedAt })
    })
  })

const probeOnce = async (url: string, timeout: number) => {
  const { body, latency } = await timedGet(url, timeout)
  if (!isJsonObject(body)) throw new Error('invalid body')
  return latency
}

const runProbe = async (timeout: number): Promise<AccelProbeResult[]> => {
  const probeUrl = rawFileUrl(PROBE_PATH)
  const results = await Promise.all(
    ACCEL_SOURCES.map(async (source) => {
      const url = toAccelUrl(source, probeUrl)
      if (!url) return null
      try {
        return { id: source.id, label: source.label, latency: await probeOnce(url, timeout) }
      } catch {
        return null
      }
    })
  )

  return results
    .filter((result): result is AccelProbeResult => result != null)
    .sort((a, b) => a.latency - b.latency)
}

let scanTask: Promise<AccelProbeResult[]> | null = null
let scanResults: AccelProbeResult[] = []
let scanAt = 0

const scanAccelSources = (timeout: number): Promise<AccelProbeResult[]> => {
  if (scanResults.length && Date.now() - scanAt <= SCAN_REUSE_WINDOW) {
    return Promise.resolve(scanResults)
  }
  if (scanTask) return scanTask
  scanTask = runProbe(timeout)
    .then((results) => {
      if (results.length) {
        scanResults = results
        scanAt = Date.now()
      }
      return results
    })
    .finally(() => {
      scanTask = null
    })
  return scanTask
}

let memoryCache: AccelCache | null | undefined

const readCache = async (maxAge: number): Promise<AccelCache | null> => {
  if (memoryCache === undefined) {
    try {
      memoryCache = await getData<AccelCache>(storageDataPrefix.githubAccel)
    } catch {
      memoryCache = null
    }
  }
  const cache = memoryCache
  if (!cache || !cache.sourceId) return null
  if (Date.now() - cache.at > maxAge) return null
  if (!ACCEL_SOURCES.some((source) => source.id === cache.sourceId)) return null
  return cache
}

const writeCache = async (cache: AccelCache) => {
  memoryCache = cache
  try {
    await saveData(storageDataPrefix.githubAccel, cache)
  } catch {}
}

const withCacheBust = (url: string) => `${url}${url.includes('?') ? '&' : '?'}lx=${Date.now()}`

const orderByProbe = (candidates: AccelCandidate[], measured: AccelProbeResult[]) => {
  const latencyMap = new Map(measured.map((item) => [item.id, item.latency]))
  const reachable = candidates
    .filter((candidate) => latencyMap.has(candidate.id))
    .sort((a, b) => latencyMap.get(a.id)! - latencyMap.get(b.id)!)
  const rest = candidates.filter((candidate) => !latencyMap.has(candidate.id))
  return [...reachable, ...rest]
}

const rankCandidates = async (candidates: AccelCandidate[], measured: AccelProbeResult[]) => {
  const ranked = orderByProbe(candidates, measured)
  const best = ranked[0]
  await writeCache({
    sourceId: best.id,
    latency: measured[0]?.id === best.id ? measured[0].latency : 0,
    at: Date.now(),
  })
  return ranked
}

export const fetchViaAccel = async <T>(
  githubUrl: string,
  validate: (body: unknown) => boolean,
  options: { timeout?: number } = {}
): Promise<T> => {
  const { timeout = FETCH_TIMEOUT } = options
  const candidates = buildCandidates(githubUrl).map((candidate) => ({
    ...candidate,
    url: withCacheBust(candidate.url),
  }))
  if (!candidates.length) throw new Error('no accelerator available')

  const cache = await readCache(CACHE_MAX_AGE)
  const preferred = cache && candidates.find((candidate) => candidate.id === cache.sourceId)
  if (preferred) {
    try {
      const { body } = await timedGet(preferred.url, timeout)
      if (validate(body)) return body as T
    } catch {}
  }

  const measured = await scanAccelSources(PROBE_TIMEOUT)
  const ranked = measured.length ? await rankCandidates(candidates, measured) : candidates
  log.info(
    `APP github_accel_fetch source=${ranked[0].id} scanned=${measured.length} cached=${
      cache ? cache.sourceId : 'none'
    } retry=${preferred ? 'cache_miss' : 'no_cache'}`
  )

  let lastError: unknown = null
  for (const candidate of ranked.slice(0, MAX_META_TRIES)) {
    try {
      const { body } = await timedGet(candidate.url, timeout)
      if (validate(body)) return body as T
      lastError = new Error('invalid body')
    } catch (err) {
      lastError = err
    }
  }

  log.info(`APP github_accel_failed tested=${Math.min(ranked.length, MAX_META_TRIES)} reason=all_failed`)
  throw lastError ?? new Error('all accelerators failed')
}

export const getAccelOrder = async (
  githubUrl: string,
  options: { force?: boolean; timeout?: number } = {}
): Promise<AccelCandidate[]> => {
  const { force = false, timeout = PROBE_TIMEOUT } = options
  const candidates = buildCandidates(githubUrl)
  if (candidates.length <= 1) return candidates

  if (!force) {
    const cache = await readCache(CACHE_MAX_AGE)
    if (cache) {
      const index = candidates.findIndex((candidate) => candidate.id === cache.sourceId)
      if (index > 0) candidates.unshift(...candidates.splice(index, 1))
      return candidates
    }
  }

  const measured = await scanAccelSources(timeout)
  if (!measured.length) {
    log.info(`APP github_accel_probe failed tested=${candidates.length} reason=all_unreachable`)
    return candidates
  }

  const ranked = await rankCandidates(candidates, measured)
  log.info(
    `APP github_accel_select best=${ranked[0].id} latency_ms=${measured[0].latency} reachable=${
      measured.length
    }/${candidates.length}`
  )

  return ranked
}

export const getAcceleratedFileUrl = async (url: string): Promise<string> => {
  if (!isGithubFileUrl(url)) return url
  const candidates = buildCandidates(url)
  if (!candidates.length) return url
  try {
    const cache = await readCache(CACHE_MAX_AGE)
    const preferred = cache && candidates.find((candidate) => candidate.id === cache.sourceId)
    return (preferred ?? candidates[0]).url
  } catch {
    return candidates[0].url
  }
}
