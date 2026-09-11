import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import CookieManager from '@react-native-cookies/cookies'
import WebView, { type WebViewProps } from 'react-native-webview'
import { log } from '@/utils/log'
import {
  completeWyRenewal,
  setWyRenewalListener,
  takePendingWyRenewal,
  type WyRenewalRequest,
} from '@/utils/wyRenewal'

const PAGE_URL = 'https://music.163.com/'

/**
 * 网易票据续期的隐藏 WebView 执行器（挂载于 Home 根部）。
 *
 * 流程：wy/user.js 发起续期 → 队列 → 本组件把当前 CK 写入 WebView Cookie 存储 →
 * 加载 music.163.com 页面 → 注入 fetch（浏览器栈发出，指纹放行）→ 服务器轮换票据并
 * 通过 Set-Cookie 写回 WebView 存储 → CookieManager 读回新 CK → 回调 wy/user.js 持久化。
 */
export default () => {
  const webViewRef = useRef<WebView>(null)
  const [request, setRequest] = useState<WyRenewalRequest | null>(null)
  const [pageReady, setPageReady] = useState(false)
  const injectedRef = useRef(0)

  useEffect(() => {
    setWyRenewalListener((req) => setRequest(req))
    const pending = takePendingWyRenewal()
    if (pending) setRequest(pending)
    return () => setWyRenewalListener(null)
  }, [])

  useEffect(() => {
    if (!request || !pageReady || injectedRef.current === request.id) return
    injectedRef.current = request.id
    // 先把当前 CK 同步进 WebView Cookie 存储，保证 fetch 带上正确票据
    const fields = request.cookie.split(';').map((s) => s.trim()).filter(Boolean)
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
    ).then(() => {
      log.info('[登录][网易]WebView 续期：注入请求', { id: request.id })
      webViewRef.current?.injectJavaScript(`(function(){
        fetch('https://music.163.com/weapi/login/token/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: '${request.body}'
        }).then(function (r) { return r.text() }).then(function (t) {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ id: ${request.id}, body: t }))
        }).catch(function (e) {
          window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify({ id: ${request.id}, error: String(e) }))
        });
      });`)
    })
  }, [request, pageReady])

  const handleMessage = (event: { nativeEvent: { data: string } }) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data)
      if (!request || msg.id !== request.id) return
      if (msg.error) {
        log.error('[登录][网易]WebView 续期请求异常', { message: msg.message || msg.error })
        completeWyRenewal(request.id, { code: -1, musicU: '', csrf: '', rawBody: msg.error })
        setRequest(null)
        return
      }
      let code = 0
      try {
        code = JSON.parse(msg.body).code
      } catch {}
      // 轮换后的新票据已由 WebView 网络层写入 Cookie 存储，读回
      void CookieManager.get(PAGE_URL, true).then((cookies) => {
        const musicU = cookies?.MUSIC_U?.value || ''
        const csrf = cookies?.__csrf?.value || ''
        log.info('[登录][网易]WebView 续期完成', {
          code,
          musicURotated: Boolean(musicU) && musicU !== (request.cookie.match(/MUSIC_U=([^;]+)/) || [])[1],
        })
        completeWyRenewal(request.id, { code, musicU, csrf, rawBody: msg.body })
        setRequest(null)
        setPageReady(false)
      })
    } catch {
      /* 忽略无法解析的消息 */
    }
  }

  if (!request) return null

  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        ref={webViewRef}
        source={{ uri: PAGE_URL }}
        style={styles.webview}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onLoadEnd={() => setPageReady(true)}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(e) => {
          const url = e.url || ''
          return url === PAGE_URL || url.startsWith(PAGE_URL)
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
    opacity: 0,
    overflow: 'hidden',
  },
  webview: { width: 1, height: 1 },
})
