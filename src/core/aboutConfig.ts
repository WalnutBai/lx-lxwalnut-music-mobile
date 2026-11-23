import { useEffect, useState } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { fetchViaAccel, rawFileUrl } from '@/utils/githubAccel'
import { log } from '@/utils/log'

export interface CommunityGroupInfo {
  groupId: string
  label?: string
}

export interface AboutConfig {
  communityGroup: CommunityGroupInfo | null
  showSponsor: boolean
}

interface AboutConfigPayload {
  groupId?: string
  label?: string
  showSponsor?: boolean
}

const aboutUrl = rawFileUrl('publish/about.json')
const OVERRIDE_KEY = 'debug_custom_about_config'
const CACHE_TTL = 10 * 60 * 1000

let cachedConfig: AboutConfig | null = null
let cachedAt = 0
let pending: Promise<AboutConfig | null> | null = null
let overrideConfig: AboutConfigPayload | null | undefined

const normalize = (payload: AboutConfigPayload): AboutConfig => {
  const groupId = payload.groupId?.trim()
  const label = payload.label?.trim()
  return {
    communityGroup: groupId ? (label ? { groupId, label } : { groupId }) : null,
    showSponsor: payload.showSponsor === true,
  }
}

const readOverride = async (): Promise<AboutConfigPayload | null> => {
  if (overrideConfig !== undefined) return overrideConfig
  try {
    const raw = await AsyncStorage.getItem(OVERRIDE_KEY)
    overrideConfig = raw ? (JSON.parse(raw) as AboutConfigPayload) : null
  } catch {
    overrideConfig = null
  }
  return overrideConfig
}

export const loadAboutConfigOverride = async () => {
  const override = await readOverride()
  return override ? normalize(override) : null
}

export const saveAboutConfigOverride = async (override: AboutConfigPayload | null) => {
  overrideConfig = override
  cachedAt = 0
  cachedConfig = null
  pending = null
  try {
    if (override) await AsyncStorage.setItem(OVERRIDE_KEY, JSON.stringify(override))
    else await AsyncStorage.removeItem(OVERRIDE_KEY)
  } catch {}
}

export const getAboutConfig = async (): Promise<AboutConfig | null> => {
  const override = await readOverride()
  if (override) return normalize(override)

  if (cachedAt && Date.now() - cachedAt < CACHE_TTL) return cachedConfig
  if (pending) return pending

  pending = fetchViaAccel<AboutConfigPayload>(
    aboutUrl,
    (info) => info != null && typeof info === 'object'
  )
    .then((payload) => normalize(payload))
    .catch((err) => {
      log.info(`APP about_config_fetch_failed reason=${(err as any)?.message || err || 'unknown'}`)
      return null
    })
    .then((config) => {
      cachedConfig = config
      cachedAt = Date.now()
      return config
    })
    .finally(() => {
      pending = null
    })

  return pending
}

export const useAboutConfig = () => {
  const [config, setConfig] = useState<AboutConfig | null>(cachedConfig)

  useEffect(() => {
    let alive = true
    void getAboutConfig().then((next) => {
      if (alive) setConfig(next)
    })
    return () => {
      alive = false
    }
  }, [])

  return config
}
