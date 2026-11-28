interface AccountPayload {
  [key: string]: unknown
  data?: AccountPayload | AccountPayload[]
  profile?: AccountPayload
  creator?: AccountPayload
  user?: AccountPayload
  userinfo?: AccountPayload
  userInfo?: AccountPayload
  user_info?: AccountPayload
  info?: AccountPayload
  base_info?: AccountPayload
  baseInfo?: AccountPayload
}

const NAME_KEYS = [
  'nickname',
  'nick_name',
  'nickName',
  'nick',
  'username',
  'user_name',
  'hostname',
  'name',
] as const

const AVATAR_KEYS = [
  'avatarUrl',
  'avatar_url',
  'avatar',
  'headpic',
  'headPic',
  'head_url',
  'headUrl',
  'user_pic',
  'user_img',
  'headimg',
  'head_img',
  'pic',
  'img',
] as const

const NESTED_KEYS = [
  'data',
  'profile',
  'creator',
  'user',
  'userinfo',
  'userInfo',
  'user_info',
  'info',
  'base_info',
  'baseInfo',
] as const

const getString = (value: AccountPayload, keys: readonly string[]) => {
  for (const key of keys) {
    const candidate = value[key]
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim()
    if (typeof candidate === 'number') return String(candidate)
  }
  return ''
}

const collectCandidates = (value: unknown) => {
  const result: AccountPayload[] = []
  const queue: Array<{ value: AccountPayload; depth: number }> = [
    { value: value as AccountPayload, depth: 0 },
  ]

  while (queue.length) {
    const current = queue.shift()!
    if (!current.value || typeof current.value !== 'object' || Array.isArray(current.value))
      continue
    result.push(current.value)
    if (current.depth >= 4) continue

    for (const key of NESTED_KEYS) {
      const nested = current.value[key]
      if (Array.isArray(nested)) {
        for (const item of nested) {
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            queue.push({ value: item as AccountPayload, depth: current.depth + 1 })
          }
        }
      } else if (nested && typeof nested === 'object') {
        queue.push({ value: nested as AccountPayload, depth: current.depth + 1 })
      }
    }
  }
  return result
}

export const normalizeAccountAvatar = (avatar: string) => {
  if (!avatar) return ''
  let url = avatar.replace(/\{size\}/g, '240')
  if (url.startsWith('//')) url = `https:${url}`
  else if (url.startsWith('http://')) url = `https://${url.slice(7)}`
  return url
}

export const extractAccountInfo = (value: unknown) => {
  const candidates = collectCandidates(value)
  let name = ''
  let avatar = ''
  let userId = ''

  for (const candidate of candidates) {
    name ||= getString(candidate, NAME_KEYS)
    avatar ||= getString(candidate, AVATAR_KEYS)
    userId ||= getString(candidate, ['userId', 'userid', 'user_id', 'uin', 'id'])
    if (name && avatar && userId) break
  }

  return { name, avatar: normalizeAccountAvatar(avatar), userId }
}
