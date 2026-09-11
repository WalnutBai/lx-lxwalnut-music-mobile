import CookieManager from '@react-native-cookies/cookies'
import { log } from '@/utils/log'

/**
 * 只清理指定域名下的 cookie，其它平台的 WebView 会话保持不动。
 *
 * ⚠️ 禁止用 `CookieManager.clearAll()` 代替本函数。
 * Android 端它的实现是 `android.webkit.CookieManager.removeAllCookies()`，
 * 会**清空所有域名**的 cookie —— 网易一动就会把 QQ / 小米 / 酷狗的登录会话一起干掉
 * （小米运行时就是靠 cookie jar 鉴权的）。`useWebKit` 参数在 Android 上会被忽略。
 *
 * 本库的 `clearByName` 在 Android 端是直接 reject（NOT_SUPPORTED）的，
 * 所以只能「读出该域名下的 cookie，再用过期时间逐个覆盖」来删除。
 */
export const clearCookiesByDomain = async (url: string): Promise<number> => {
  try {
    const cookies = await CookieManager.get(url, true)
    const list = Object.values(cookies ?? {})
    if (!list.length) {
      log.info('[Cookie] 域名下没有 cookie，无需清理', { url })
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
          log.warn('[Cookie] 删除单条 cookie 失败', { url, name: cookie.name, error })
        }
      })
    )

    log.info('[Cookie] 已按域名清理', { url, total: list.length, cleared })

    // 自检：过期覆盖在个别 ROM 上可能不生效。留一条可核对的事实，便于真机排查。
    const left = Object.keys((await CookieManager.get(url, true)) ?? {})
    if (left.length) {
      log.warn('[Cookie] 清理后该域名下仍残留 cookie', { url, remaining: left })
    }

    return cleared
  } catch (error) {
    log.error('[Cookie] 按域名清理失败', { url, error })
    return 0
  }
}

/**
 * 批量清理多个域名。用于「退出登录」这类需要清掉一个平台全部域名的场景。
 */
export const clearCookiesByDomains = async (urls: string[]): Promise<void> => {
  for (const url of urls) {
    await clearCookiesByDomain(url)
  }
}

/**
 * 从 cookie 串里取出指定字段的值（不做解码，原样返回）。
 */
export const getCookieField = (cookie: string, name: string): string => {
  if (!cookie) return ''
  const matched = cookie.match(new RegExp(`(?:^|;)\\s*${name}=([^;]*)`))
  return matched ? matched[1] : ''
}
