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
// 桌面 UA：手机 UA 会被 302 到 m.music.163.com，而 weapi 同源要求页面必须停在 music.163.com
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'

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
    log.info('[登录][网易]WebView 续期：开始写入 Cookie', { id: request.id, fields: fields.length })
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
        log.info('[登录][网易]WebView 续期：Cookie 写入完成，注入请求', { id: request.id })
        // 全阶段回报：start / status / error 任一环节出问题都能从日志看到，不再"静默超时"
        webViewRef.current?.injectJavaScript(`(function(){
        var post = function (o) {
          try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(o)) } catch (e) {}
        };
        try {
          post({ id: ${request.id}, stage: 'start', href: String(location.href) });
          fetch('https://music.163.com/weapi/login/token/refresh', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: '${request.body}'
          }).then(function (r) {
            return r.text().then(function (t) {
              post({ id: ${request.id}, status: r.status, body: t })
            })
          }).catch(function (e) {
            post({ id: ${request.id}, error: String(e) })
          });
        } catch (e) {
          post({ id: ${request.id}, error: 'inject: ' + String(e) })
        }
      });`)
      },
      (err) => {
        // Cookie 写入失败不能静默吞掉——此前无 catch 时整条链静默死亡，表现为零日志超时
        log.error('[登录][网易]WebView 续期：Cookie 写入失败', {
          id: request.id,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    )
  }, [request, pageReady])

  const handleMessage = (event: { nativeEvent: { data: string } }) => {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(event.nativeEvent.data)
    } catch {
      log.warn('[登录][网易]WebView 消息无法解析', { data: String(event.nativeEvent.data).slice(0, 200) })
      return
    }
    if (!request) return
    if (msg.id !== request.id) {
      log.warn('[登录][网易]WebView 消息 id 不匹配（忽略）', { msgId: msg.id, expectId: request.id })
      return
    }
    if (msg.stage === 'start') {
      log.info('[登录][网易]WebView fetch 已开始', { href: msg.href })
      return
    }
    if (msg.error) {
      log.error('[登录][网易]WebView 续期请求异常', { error: String(msg.error) })
      completeWyRenewal(request.id, { code: -1, musicU: '', csrf: '', rawBody: String(msg.error) })
      setRequest(null)
      return
    }
    const rawBody = String(msg.body ?? '')
    let code = 0
    try {
      code = JSON.parse(rawBody).code
    } catch {}
    // 轮换后的新票据已由 WebView 网络层写入 Cookie 存储，读回
    void CookieManager.get(PAGE_URL, true).then((cookies) => {
      const musicU = cookies?.MUSIC_U?.value || ''
      const csrf = cookies?.__csrf?.value || ''
      log.info('[登录][网易]WebView 续期完成', {
        status: msg.status,
        code,
        rawBody: rawBody.slice(0, 200),
        musicURotated: Boolean(musicU) && musicU !== (request.cookie.match(/MUSIC_U=([^;]+)/) || [])[1],
      })
      completeWyRenewal(request.id, { code, musicU, csrf, rawBody })
      setRequest(null)
    })
  }

  if (!request) return null

  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        ref={webViewRef}
        source={{ uri: PAGE_URL }}
        style={styles.webview}
        userAgent={DESKTOP_UA}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onLoadStart={(e) => log.info('[登录][网易]WebView 加载开始', { url: e.nativeEvent.url })}
        onLoadEnd={(e) => {
          log.info('[登录][网易]WebView 加载结束', { url: e.nativeEvent.url })
          setPageReady(true)
        }}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(e) => {
          const url = e.url || ''
          let host = ''
          try {
            host = new URL(url).hostname || ''
          } catch {
            log.warn('[登录][网易]WebView 无法解析的跳转地址', { url })
            return false
          }
          // 允许网易主域/子域（含重定向链），其余（外链广告等）拦截
          const ok = /(^|\.)music\.163\.com$/.test(host)
          if (!ok) log.warn('[登录][网易]WebView 拦截跳转', { url })
          return ok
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
