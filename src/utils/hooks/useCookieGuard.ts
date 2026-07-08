import { toast } from '@/utils/tools'
import { stringMd5 } from 'react-native-quick-md5'

type Platform = 'tx' | 'wy' | 'kg'

const platformDefaultMessage: Record<Platform, string> = {
  tx: 'QQ音乐 Cookie 已过期，请前往设置更新',
  wy: '网易云音乐 Cookie 已过期，请前往设置更新',
  kg: '酷狗 Cookie 已过期，请前往设置更新',
}

const lastToastTime: Record<Platform, number> = { tx: 0, wy: 0, kg: 0 }
const TOAST_COOLDOWN = 5000

const expiredCookieCache: Record<Platform, { hash: string; expired: boolean }> = {
  tx: { hash: '', expired: false },
  wy: { hash: '', expired: false },
  kg: { hash: '', expired: false },
}

export function showCookieExpiredToast(platform: Platform, message?: string) {
  const now = Date.now()
  if (now - lastToastTime[platform] < TOAST_COOLDOWN) return
  lastToastTime[platform] = now
  toast(message || platformDefaultMessage[platform])
}

export function markCookieExpired(platform: Platform, cookieHash: string, message?: string) {
  const cached = expiredCookieCache[platform]
  if (cached.expired && cached.hash === cookieHash) return
  expiredCookieCache[platform] = { hash: cookieHash, expired: true }
  showCookieExpiredToast(platform, message)
}
