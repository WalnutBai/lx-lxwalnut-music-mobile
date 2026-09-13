type Platform = 'tx' | 'wy' | 'kg'

const expiredCookieCache: Record<Platform, { hash: string; expired: boolean }> = {
  tx: { hash: '', expired: false },
  wy: { hash: '', expired: false },
  kg: { hash: '', expired: false },
}

export function markCookieExpired(platform: Platform, cookieHash: string, _message?: string) {
  const cached = expiredCookieCache[platform]
  if (cached.expired && cached.hash === cookieHash) return
  expiredCookieCache[platform] = { hash: cookieHash, expired: true }
}
