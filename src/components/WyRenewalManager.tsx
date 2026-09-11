import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import CookieManager from '@react-native-cookies/cookies'
import WebView from 'react-native-webview'
import { log } from '@/utils/log'
import {
  completeWyRenewal,
  setWyRenewalListener,
  takePendingWyRenewal,
  type WyRenewalRequest,
} from '@/utils/wyRenewal'

const PAGE_URL = 'https://music.163.com/'
const WEAPI_URL = 'https://music.163.com/weapi/login/token/refresh'
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
// 轮询参数：POST 响应的 Set-Cookie 会立即落库，2s 一次最多 10 次（20s，留在外层 30s 超时之内）
const POLL_INTERVAL = 2000
const POLL_MAX = 10

const randHex = (len: number) =>
  Array.from({ length: len }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')

// 续期接口必需的 Cookie 环境字段（PC 实测：缺了服务器回 400）。
// source.headers 在 POST 下不受支持，浏览器导航会自动携带 Cookie 存储里的全部字段，
// 所以把这些字段作为 Cookie 写入，效果与自定义 Cookie 头完全等价（对齐 api-enhanced pc profile）。
const ENV_COOKIE_FIELDS: Array<[string, string]> = [
  ['__remember_me', 'true'],
  ['ntes_kaola_ad', '1'],
  ['_ntes_nuid', randHex(32)],
  ['_ntes_nnid', `${randHex(32)},${Date.now()}`],
  ['deviceId', randHex(32)],
  ['WNMCID', `${randHex(6)}.${Date.now()}.01.0`],
  ['WEVNSM', '1.0.0'],
  ['NMTID', `00O${randHex(38)}`],
  ['os', 'pc'],
  ['appver', '3.1.17.204416'],
  ['osver', 'Microsoft-Windows-10-Professional-build-19045-64bit'],
  ['channel', 'netease'],
]

/**
 * 网易票据续期的隐藏 WebView 执行器（挂载于 Home 根部）。
 *
 * 流程：wy/user.js 发起续期 → 队列 → 本组件把当前 CK 写入 WebView Cookie 存储 →
 * WebView 以 POST 导航方式直接请求 weapi 续期接口（浏览器栈发出，指纹放行，
 * ⚠️ 不用 injectJavaScript/fetch——真机实测注入脚本与消息回传通道均不可达）→
 * 响应的 Set-Cookie（轮换后的新票据）自动写入 WebView 存储 → 轮询 CookieManager
 * 发现 MUSIC_U 变化 → 回调 wy/user.js 持久化。
 */
export default () => {
  const [request, setRequest] = useState<WyRenewalRequest | null>(null)
  const [readyToPost, setReadyToPost] = useState(false)
  const pollStartedRef = useRef('')

  useEffect(() => {
    setWyRenewalListener((req) => setRequest(req))
    const pending = takePendingWyRenewal()
    if (pending) setRequest(pending)
    return () => setWyRenewalListener(null)
  }, [])

  // 请求到达：先把 CK 写入 WebView Cookie 存储，完成后再挂载 WebView 发起 POST 导航
  useEffect(() => {
    if (!request) {
      setReadyToPost(false)
      return
    }
    setReadyToPost(false)
    const fields = [
      ...request.cookie.split(';').map((s) => s.trim()).filter(Boolean),
      ...ENV_COOKIE_FIELDS.map(([n, v]) => `${n}=${v}`),
    ]
    log.info('[登录][网易]WebView 续期：开始写入 Cookie', {
      id: request.id,
      fields: fields.length,
      note: 'CK 字段 + 环境字段（PC 实测缺环境字段服务器回 400）',
    })
    let cancelled = false
    void Promise.all(
      fields.map(async (pair) => {
        const idx = pair.indexOf('=')
        if (idx <= 0) return
        await CookieManager.set(
          PAGE_URL,
          { name: pair.slice(0, idx), value: pair.slice(idx + 1), path: '/' },
          true
        )
      })
    ).then(
      () => {
        if (cancelled) return
        log.info('[登录][网易]WebView 续期：Cookie 写入完成，发起 POST 导航', { id: request.id })
        setReadyToPost(true)
      },
      (err) => {
        if (cancelled) return
        log.error('[登录][网易]WebView 续期：Cookie 写入失败', {
          id: request.id,
          error: err instanceof Error ? err.message : String(err),
        })
        completeWyRenewal(request.id, {
          code: -1,
          musicU: '',
          csrf: '',
          rawBody: `cookie write failed: ${err instanceof Error ? err.message : String(err)}`,
        })
        setRequest(null)
      }
    )
    return () => {
      cancelled = true
    }
  }, [request])

  const startPolling = (req: WyRenewalRequest) => {
    if (pollStartedRef.current === String(req.id)) return
    pollStartedRef.current = String(req.id)
    const oldMusicU = (req.cookie.match(/MUSIC_U=([^;]+)/) || [])[1] || ''
    let attempts = 0
    const pollTimer = setInterval(() => {
      attempts += 1
      void CookieManager.get(PAGE_URL, true).then((cookies) => {
        const musicU = cookies?.MUSIC_U?.value || ''
        const csrf = cookies?.__csrf?.value || ''
        const rotated = Boolean(musicU) && musicU !== oldMusicU
        log.info('[登录][网易]WebView Cookie 轮询', {
          id: req.id,
          attempt: attempts,
          hasMusicU: Boolean(musicU),
          rotated,
        })
        if (musicU && rotated) {
          clearInterval(pollTimer)
          log.info('[登录][网易]WebView 续期完成：票据已轮换', {
            id: req.id,
            oldPrefix: oldMusicU.slice(0, 12),
            newPrefix: musicU.slice(0, 12),
          })
          completeWyRenewal(req.id, {
            code: 200,
            musicU,
            csrf,
            rawBody: 'rotated (post navigation)',
          })
          setRequest(null)
        } else if (attempts >= POLL_MAX) {
          clearInterval(pollTimer)
          log.error('[登录][网易]WebView 续期失败：Cookie 未轮换', {
            id: req.id,
            attempts,
            note: 'POST 响应未下发新票据（服务器拒绝），或导航未完成',
          })
          completeWyRenewal(req.id, {
            code: -1,
            musicU: '',
            csrf: '',
            rawBody: 'cookie poll timeout: MUSIC_U not rotated (post navigation)',
          })
          setRequest(null)
        }
      })
    }, POLL_INTERVAL)
  }

  const handleLoadEnd = (url: string) => {
    if (!request) return
    if (url.startsWith(WEAPI_URL)) {
      // POST 导航的响应已到达（Set-Cookie 已落库），开始轮询
      log.info('[登录][网易]WebView 续期：POST 响应到达', { id: request.id, url })
      startPolling(request)
    } else if (url === PAGE_URL) {
      log.info('[登录][网易]WebView 页面加载结束（等待 POST 导航）', { id: request.id })
    }
  }

  if (!request || !readyToPost) return null

  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        source={{
          uri: WEAPI_URL,
          method: 'POST',
          body: request.body,
          // 注意：source.headers 在 POST 下不受支持（真机警告），Content-Type 由
          // Android WebView.postUrl 默认给 application/x-www-form-urlencoded，正好符合 weapi 要求；
          // 其余身份/环境信息全部经 Cookie 存储携带
        }}
        style={styles.webview}
        userAgent={DESKTOP_UA}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onLoadStart={(e) => log.info('[登录][网易]WebView 加载开始', { url: e.nativeEvent.url })}
        onLoadEnd={(e) => handleLoadEnd(e.nativeEvent.url || '')}
        onShouldStartLoadWithRequest={(e) => {
          const url = e.url || ''
          let host = ''
          try {
            host = new URL(url).hostname || ''
          } catch {
            return false
          }
          return /(^|\.)music\.163\.com$/.test(host)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    width: 1,
    height: 1,
    // 不用 opacity:0——部分 Android WebView 对全透明层有渲染降级行为，1x1 本身已不可见
    overflow: 'hidden',
  },
  webview: { width: 1, height: 1 },
})
