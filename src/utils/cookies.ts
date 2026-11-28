import CookieManager from '@react-native-cookies/cookies'
import { log } from '@/utils/log'

export const clearCookiesByDomain = async (url: string): Promise<number> => {
  try {
    const cookies = await CookieManager.get(url, true)
    const list = Object.values(cookies ?? {})
    if (!list.length) {
      return 0
    }

    const expired = new Date(0).toUTCString()
    let cleared = 0
    await Promise.all(
      list.map(async (cookie) => {
        try {
          await CookieManager.set(
            url,
            {
              name: cookie.name,
              value: '',
              path: cookie.path || '/',
              ...(cookie.domain ? { domain: cookie.domain } : {}),
              expires: expired,
              secure: cookie.secure,
              httpOnly: cookie.httpOnly,
            },
            true
          )
          cleared += 1
        } catch (error) {
          log.warn(
            `ACCOUNT cookie_clear_item_failed url=${url} name=${cookie.name} reason=unknown action=continue`,
            error
          )
        }
      })
    )

    const left = Object.keys((await CookieManager.get(url, true)) ?? {})
    if (left.length) {
      log.warn(`ACCOUNT cookie_clear_incomplete url=${url} reason=unknown action=retry_required`)
    }

    return cleared
  } catch (error) {
    log.error(`ACCOUNT cookie_clear_failed url=${url} stage=clear reason=unknown`, error)
    return 0
  }
}

export const clearCookiesByDomains = async (urls: string[]): Promise<void> => {
  for (const url of urls) {
    await clearCookiesByDomain(url)
  }
}

export const getCookieField = (cookie: string, name: string): string => {
  if (!cookie) return ''
  const matched = cookie.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))
  return matched ? matched[1] : ''
}
