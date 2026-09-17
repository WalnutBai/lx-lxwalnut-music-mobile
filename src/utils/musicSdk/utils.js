import { stringMd5 } from 'react-native-quick-md5'
import { decodeName } from '../index'
import settingState from '@/store/setting/state'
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

/**
 * 按点号路径从对象里取值（`creator.avatarUrl`），任一层缺失返回 undefined。
 */
const readPath = (obj, path) =>
  path.split('.').reduce((acc, key) => (acc == null ? acc : acc[key]), obj)

/**
 * 递归收集对象里「疑似头像」的键路径：键名含 pic/avatar/head/icon/img 且值是以 http 开头的字符串。
 * 仅在取头像失败时用于诊断，深度限制 2 层避免把整个响应遍历一遍。
 */
const collectAvatarLikeKeys = (obj, prefix = '', depth = 0, out = []) => {
  if (!obj || typeof obj !== 'object' || depth > 2) return out
  Object.keys(obj).forEach((key) => {
    const val = obj[key]
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof val === 'string' && /^https?:/.test(val) && /(pic|avatar|head|icon|img)/i.test(key)) {
      out.push(path)
    } else if (val && typeof val === 'object' && !Array.isArray(val)) {
      collectAvatarLikeKeys(val, path, depth + 1, out)
    }
  })
  return out
}

/**
 * 取歌单发布者头像地址。
 *
 * ⚠️ 各平台字段名不统一，同一平台换接口版本也会变，所以按候选路径逐个尝试，
 * 取到第一个非空字符串就用；全部落空时打一条 `console.log`（Metro 终端可见，
 * 不走软件内日志系统、不受日志开关门控），列出该响应里「疑似头像」的键路径，
 * 便于按实测结果补候选。日志不截断。
 */
export const pickAuthorAvatar = (source, obj, candidates = []) => {
  for (const path of candidates) {
    const val = readPath(obj, path)
    if (typeof val === 'string' && val) return val
  }
  const likeKeys = collectAvatarLikeKeys(obj)
  console.log(
    `[歌单发布者头像] ${source} 未取到 | 候选=${candidates.join(' / ')} | 响应中疑似头像的键=${
      likeKeys.length ? likeKeys.join(' / ') : '(无)'
    }`
  )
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
