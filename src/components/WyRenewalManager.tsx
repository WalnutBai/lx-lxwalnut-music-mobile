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
// 轮询参数：续期成功服务器会立即 Set-Cookie 轮换 MUSIC_U，2s 一次最多 12 次（24s，留在外层 30s 超时之内）
const POLL_INTERVAL = 2000
const POLL_MAX = 12

/**
 * 网易票据续期的隐藏 WebView 执行器（挂载于 Home 根部）。
 *
 * 流程：wy/user.js 发起续期 → 队列 → 本组件把当前 CK 写入 WebView Cookie 存储 →
 * 加载 music.163.com 页面 → 注入 fetch（浏览器栈发出，指纹放行）→ 服务器轮换票据并
 * 通过 Set-Cookie 写入 WebView 存储 → 轮询 CookieManager 发现 MUSIC_U 变化 → 回调持久化。
 *
 * ⚠️ 成败判定不依赖 JS 消息回传（实测设备上 postMessage/自定义 scheme 均不可达），
 * 而是轮询 Cookie 存储：MUSIC_U 轮换 = 服务器接受并签发新票据。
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
        // fetch 发出即不管（fire-and-forget）：成败通过「Cookie 轮询」判定，
        // 同时把执行状态/服务器响应写进状态 Cookie（document.cookie 不依赖消息通道，
        // 实测设备的 postMessage/scheme 通道均不可达，状态 Cookie 是唯一可靠回传）
        webViewRef.current?.injectJavaScript(`(function(){
        var setStatus = function (v) {
          try { document.cookie = 'wy_renewal_status=' + v + '; path=/' } catch (e) {}
        };
        try {
          setStatus('start_' + Date.now())
          var ctrl = new AbortController()
          var timer = setTimeout(function () { try { ctrl.abort() } catch (e) {} }, 20000)
          fetch('https://music.163.com/weapi/login/token/refresh', {
            method: 'POST',
            credentials: 'include',
            signal: ctrl.signal,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: '${request.body}'
          }).then(function (r) {
            return r.text().then(function (t) {
              clearTimeout(timer)
              setStatus('resp' + r.status + '_' + encodeURIComponent(String(t).slice(0, 120)))
            })
          }).catch(function (e) {
            clearTimeout(timer)
            setStatus('err_' + encodeURIComponent(String(e).slice(0, 120)))
          });
        } catch (e) {
          setStatus('inject_' + encodeURIComponent(String(e).slice(0, 120)))
        }
      });`)
        // 成败判定：轮询 Cookie 存储，MUSIC_U 变化 = 服务器签发了新票据；
        // wy_renewal_status 状态 Cookie 记录 fetch 执行状态与服务器响应（确定性证据）
        const oldMusicU = (request.cookie.match(/MUSIC_U=([^;]+)/) || [])[1] || ''
        let attempts = 0
        const pollTimer = setInterval(() => {
          attempts += 1
          void CookieManager.get(PAGE_URL, true).then((cookies) => {
            const musicU = cookies?.MUSIC_U?.value || ''
            const csrf = cookies?.__csrf?.value || ''
            const statusRaw = cookies?.wy_renewal_status?.value || ''
            const status = statusRaw ? decodeURIComponent(statusRaw) : ''
            const rotated = Boolean(musicU) && musicU !== oldMusicU
            log.info('[登录][网易]WebView Cookie 轮询', {
              id: request.id,
              attempt: attempts,
              hasMusicU: Boolean(musicU),
              rotated,
              fetchStatus: status || '(未出现，脚本可能未执行)',
            })
            if (musicU && rotated) {
              clearInterval(pollTimer)
              log.info('[登录][网易]WebView 续期完成：票据已轮换', {
                id: request.id,
                oldPrefix: oldMusicU.slice(0, 12),
                newPrefix: musicU.slice(0, 12),
                fetchStatus: status,
              })
              completeWyRenewal(request.id, {
                code: 200,
                musicU,
                csrf,
                rawBody: status || 'rotated (cookie poll)',
              })
              setRequest(null)
            } else if (attempts >= POLL_MAX) {
              clearInterval(pollTimer)
              log.error('[登录][网易]WebView 续期失败：Cookie 未轮换', {
                id: request.id,
                attempts,
                fetchStatus: status || '(脚本未执行或状态 Cookie 写入失败)',
              })
              completeWyRenewal(request.id, {
                code: -1,
                musicU: '',
                csrf: '',
                rawBody: `cookie poll timeout: MUSIC_U not rotated; fetchStatus=${status || 'none'}`,
              })
              setRequest(null)
            }
          })
        }, POLL_INTERVAL)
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

  // postMessage 仅作诊断回报：有则打日志，不作为成败判定依据
  const handleMessage = (event: { nativeEvent: { data: string } }) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as Record<string, unknown>
      if (msg.stage === 'start') {
        log.info('[登录][网易]WebView fetch 已开始（诊断）', { href: msg.href })
      } else if (msg.error) {
        log.error('[登录][网易]WebView fetch 异常（诊断）', { error: String(msg.error) })
      } else if (msg.status) {
        log.info('[登录][网易]WebView fetch 响应（诊断）', { status: msg.status, body: String(msg.body).slice(0, 120) })
      }
    } catch {
      log.warn('[登录][网易]WebView 消息无法解析', { data: String(event.nativeEvent.data).slice(0, 200) })
    }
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
            return false
          }
          // 允许网易主域/子域（含重定向链），其余（外链广告等）拦截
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
