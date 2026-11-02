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
const CACHE_MAX_AGE = 30 * 60 * 1000

export type AccelKind = 'direct' | 'proxy' | 'jsdelivr'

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
  'github.dpik.top',
  'github.tbap.top',
  'ghproxy.net',
  'ghproxy.imciel.com',
  'ghproxy.cc',
  'gh-proxy.net',
  'gh.con.sh',
  'ghproxy.link',
  'ghps.cc',
  'ghproxy.cfd',
  'ghfast.top',
  'gh.llkk.cc',
  'gitproxy.click',
  'gh-proxy.ygxz.in',
  'ghproxy.homeboyc.cn',
]

const JSDELIVR_HOSTS = [
  'cdn.jsdelivr.net',
  'fastly.jsdelivr.net',
  'gcore.jsdelivr.net',
  'testingcf.jsdelivr.net',
]

const RAW_ONLY_HOSTS = new Set(['gh.con.sh', 'ghproxy.link', 'ghps.cc', 'ghproxy.cfd'])

export const ACCEL_SOURCES: AccelSource[] = [
  { id: 'direct', label: 'direct', kind: 'direct', base: '' },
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
]

export const rawFileUrl = (path: string) =>
  `${RAW_HOST}/${RELEASE_OWNER}/${RELEASE_REPO}/${RELEASE_BRANCH}/${path}`

export const releaseAssetUrl = (tag: string, fileName: string) =>
  `https://github.com/${RELEASE_OWNER}/${RELEASE_REPO}/releases/download/v${tag}/${fileName}`

const toJsdelivrUrl = (base: string, githubUrl: string) => {
  if (!githubUrl.startsWith(`${RAW_HOST}/`)) return null
  const [owner, repo, branch, ...rest] = githubUrl.slice(RAW_HOST.length + 1).split('/')
  if (!owner || !repo || !branch || !rest.length) return null
  return `${base}/gh/${owner}/${repo}@${branch}/${rest.join('/')}`
}

const toAccelUrl = (source: AccelSource, githubUrl: string) => {
  switch (source.kind) {
    case 'direct':
      return githubUrl
    case 'proxy':
      return `${source.base}${githubUrl}`
    case 'jsdelivr':
      return toJsdelivrUrl(source.base, githubUrl)
    default:
      return null
  }
}

export const buildCandidates = (githubUrl: string): AccelCandidate[] => {
  const isReleaseAsset = githubUrl.includes('/releases/download/')
  const candidates: AccelCandidate[] = []
  for (const source of ACCEL_SOURCES) {
    if (isReleaseAsset && RAW_ONLY_HOSTS.has(source.id)) continue
    const url = toAccelUrl(source, githubUrl)
    if (url) candidates.push({ ...source, url })
  }
  return candidates
}

const isValidProbeBody = (body: unknown) =>
  body != null && typeof body === 'object' && Object.keys(body as object).length > 0

const probeOnce = (url: string, timeout: number) =>
  new Promise<number>((resolve, reject) => {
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
      if (!isValidProbeBody(body)) {
        reject(new Error('invalid body'))
        return
      }
      resolve(Date.now() - startedAt)
    })
  })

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

let probeTask: Promise<AccelProbeResult[]> | null = null

const probeAccelSources = (timeout: number): Promise<AccelProbeResult[]> => {
  if (probeTask) return probeTask
  probeTask = runProbe(timeout).finally(() => {
    probeTask = null
  })
  return probeTask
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

const orderByProbe = (candidates: AccelCandidate[], measured: AccelProbeResult[]) => {
  const latencyMap = new Map(measured.map((item) => [item.id, item.latency]))
  const reachable = candidates
    .filter((candidate) => latencyMap.has(candidate.id))
    .sort((a, b) => latencyMap.get(a.id)! - latencyMap.get(b.id)!)
  const rest = candidates.filter((candidate) => !latencyMap.has(candidate.id))
  return [...reachable, ...rest]
}

export const getAccelOrder = async (
  githubUrl: string,
  options: { force?: boolean; maxAge?: number; timeout?: number } = {}
): Promise<AccelCandidate[]> => {
  const { force = false, maxAge = CACHE_MAX_AGE, timeout = PROBE_TIMEOUT } = options
  const candidates = buildCandidates(githubUrl)
  if (candidates.length <= 1) return candidates

  if (!force) {
    const cache = await readCache(maxAge)
    if (cache) {
      const index = candidates.findIndex((candidate) => candidate.id === cache.sourceId)
      if (index > 0) candidates.unshift(...candidates.splice(index, 1))
      return candidates
    }
  }

  const measured = await probeAccelSources(timeout)
  if (!measured.length) {
    log.info(`APP github_accel_probe failed tested=${candidates.length} reason=all_unreachable`)
    return candidates
  }

  const best = measured[0]
  await writeCache({ sourceId: best.id, latency: best.latency, at: Date.now() })
  log.info(
    `APP github_accel_select best=${best.id} latency_ms=${best.latency} reachable=${
      measured.length
    }/${candidates.length}`
  )

  return orderByProbe(candidates, measured)
}
