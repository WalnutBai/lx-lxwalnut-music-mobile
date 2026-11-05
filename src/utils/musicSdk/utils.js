import { stringMd5 } from 'react-native-quick-md5'
import { decodeName } from '../index'

import { getLogFilter } from '@/utils/debugLog'
import { getConfiguredUserApiId } from '@/core/userApi'

export const QUALITYS = ['master', 'atmos_plus', 'atmos', 'hires', 'flac', '320k', '192k', '128k']

export const toMD5 = (str) => stringMd5(str)

export const formatSingerName = (singers, nameKey = 'name', join = '、') => {
  if (Array.isArray(singers)) {
    const singer = []
    singers.forEach((item) => {
      let name = item[nameKey]
      if (!name) return
      singer.push(name)
    })
    return decodeName(singer.join(join))
  }
  return decodeName(String(singers ?? ''))
}

const readPath = (obj, path) =>
  path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj)

export const pickAuthorAvatar = (source, obj, candidates = []) => {
  for (const path of candidates) {
    const val = readPath(obj, path)
    if (typeof val === 'string' && val) return val
  }
  return ''
}

export const resolveQualityAlias = (source, type) => {
  const shouldLog = getLogFilter('player_quality')
  const activeApiId = getConfiguredUserApiId(source)
  if (!/^user_api/.test(activeApiId)) {
    if (shouldLog)
      console.log(
        `[LX Music SDK] No custom API detected (activeApiId: '${activeApiId}'), skipping quality alias resolution.`
      )
    return type
  }
  const supportedQualities = global.lx.qualityList[source]
  if (!supportedQualities) {
    if (shouldLog)
      console.log(
        `[LX Music SDK] No quality configuration found for source '${source}', skipping quality alias resolution.`
      )
    return type
  }
  if (type === 'hires' && !supportedQualities.includes('hires')) {
    if (shouldLog)
      console.log(
        `[LX Music SDK] Resolving quality alias for source '${source}': 'hires' -> 'flac24bit'`
      )
    return 'flac24bit'
  }
  return type
}
