import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { RELEASE_OWNER, RELEASE_REPO } from '@/config/constant'
import { httpGet } from '@/utils/request'
import { log } from '@/utils/log'

export interface Contributor {
  login: string
  contributions: number
}

const API_URL = `https://api.github.com/repos/${RELEASE_OWNER}/${RELEASE_REPO}/contributors?per_page=100`
const CACHE_KEY = 'about_contributors_cache'
const CACHE_TTL = 10 * 60 * 1000
const FETCH_TIMEOUT = 8000

export const FIXED_CONTRIBUTORS: Contributor[] = [
  { login: 'WalnutBai', contributions: 0 },
  { login: 'junkaiwei', contributions: 0 },
  { login: 'baiji6', contributions: 0 },
  { login: 'bbxyz', contributions: 0 },
  { login: '871616031', contributions: 0 },
  { login: 'cur000000', contributions: 0 },
  { login: 'lybhkswl', contributions: 0 },
  { login: 'souvenp', contributions: 0 },
]

const mergeFixedContributors = (list: Contributor[]): Contributor[] => {
  const merged = FIXED_CONTRIBUTORS.map((item) => ({ ...item }))
  const seen = new Set(merged.map((item) => item.login.toLowerCase()))
  for (const item of list) {
    const key = item.login.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }
  return merged
}

let cached: { list: Contributor[]; at: number } | null = null
let pending: Promise<Contributor[]> | null = null

const parseContributors = (body: unknown): Contributor[] | null => {
  if (!Array.isArray(body)) return null
  const list: Contributor[] = []
  const seen = new Set<string>()
  for (const item of body as Array<Record<string, unknown>>) {
    const login = typeof item?.login === 'string' ? item.login.trim() : ''
    if (!login) continue
    if (item?.type === 'Bot' || login.endsWith('[bot]')) continue
    const key = login.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const contributions = Number(item?.contributions)
    list.push({ login, contributions: Number.isFinite(contributions) ? contributions : 0 })
  }
  return list.length ? list : null
}

const fetchContributors = () =>
  new Promise<Contributor[]>((resolve, reject) => {
    httpGet(
      API_URL,
      {
        timeout: FETCH_TIMEOUT,
        silent: true,
        headers: { Accept: 'application/vnd.github+json' },
      },
      (err: unknown, resp: { statusCode?: number } | null, body: unknown) => {
        if (err) {
          reject(err)
          return
        }
        if (resp?.statusCode !== 200) {
          reject(new Error(`status ${resp?.statusCode}`))
          return
        }
        const list = parseContributors(body)
        if (!list) {
          reject(new Error('invalid body'))
          return
        }
        resolve(mergeFixedContributors(list))
      }
    )
  })

const readDiskCache = async (): Promise<Contributor[] | null> => {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY)
    if (!raw) return null
    const data = JSON.parse(raw)
    const list = parseContributors(Array.isArray(data) ? data : null)
    return list ? mergeFixedContributors(list) : null
  } catch {
    return null
  }
}

const writeDiskCache = (list: Contributor[]) => {
  void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(list)).catch(() => {})
}

export const getContributors = async (force = false): Promise<Contributor[]> => {
  if (!force && cached && Date.now() - cached.at < CACHE_TTL) return cached.list
  if (pending) return pending
  pending = fetchContributors()
    .then((list) => {
      cached = { list, at: Date.now() }
      writeDiskCache(list)
      return list
    })
    .catch(async (err) => {
      log.info(
        `APP contributors_fetch_failed reason=${(err as { message?: string })?.message || err || 'unknown'}`
      )
      const disk = await readDiskCache()
      if (disk) {
        cached = { list: disk, at: Date.now() }
        return disk
      }
      return mergeFixedContributors([])
    })
    .finally(() => {
      pending = null
    })
  return pending
}

export const useContributors = () => {
  const [list, setList] = useState<Contributor[]>(cached?.list ?? mergeFixedContributors([]))

  useEffect(() => {
    let alive = true
    void getContributors().then((next) => {
      if (alive) setList(next)
    })
    return () => {
      alive = false
    }
  }, [])

  return list
}
