import { forwardRef, useImperativeHandle, useRef, useCallback, useState } from 'react'
import { useI18n } from '@/lang'
import { StyleSheet } from 'react-native'
import WebView, { type WebViewNavigation } from 'react-native-webview'
import {
  WebLoginFooter,
  WebLoginFrame,
  type WebLoginFrameType,
} from '@/components/login/WebLoginUI'
import { toast } from '@/utils/tools'
import CookieManager from '@react-native-cookies/cookies'
import { clearCookiesByDomains } from '@/utils/cookies'
import CryptoJS from 'crypto-js'
import { updateSetting } from '@/core/common'
import { log } from '@/utils/log'

const LOGIN_URL = 'https://account.xiaomi.com/'

const SL_URL = 'https://account.xiaomi.com/pass/serviceLogin?sid=micoapi&_json=true'

const XIAOMI_COOKIE_DOMAINS = [
  'https://account.xiaomi.com',
  'https://api2.mina.mi.com',
  'https://sts.api.io.mi.com',
  'https://mina.mi.com',
]

const UA_MISERVICE =
  'APP/com.xiaomi.mihome APPV/11.3.203 iosPassportSDK/4.2.50 iOS/26.3.1 MK/aVBob25lMTcsMg== DEVT/aVBob25l DEVS/aU9T BRA/QXBwbGU= L/zh_CN'

export interface XiaomiWebLoginModalType {
  show: () => void
  refresh: () => Promise<boolean>
}

const XiaomiWebLoginModal = forwardRef<XiaomiWebLoginModalType, object>((props, ref) => {
  const t = useI18n()
  const frameRef = useRef<WebLoginFrameType>(null)
  const webViewRef = useRef<WebView>(null)
  const stsWebViewRef = useRef<WebView>(null)
  const stsResolveRef = useRef<(() => void) | null>(null)
  const slResolveRef = useRef<((text: string) => void) | null>(null)
  const slRejectRef = useRef<((e: Error) => void) | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [webUrl, setWebUrl] = useState(LOGIN_URL)
  const [stsUrl, setStsUrl] = useState('')
  const [webViewPhase, setWebViewPhase] = useState<'idle' | 'serviceLogin' | 'sts'>('idle')
  const [serviceLoginUrl, setServiceLoginUrl] = useState('')

  useImperativeHandle(ref, () => ({
    show() {
      setIsLoading(true)
      frameRef.current?.setVisible(true)
      setWebUrl(LOGIN_URL)
      setStsUrl('')
      setServiceLoginUrl('')
      setWebViewPhase('idle')
    },
    refresh: () => handleGetCookie(true),
  }))

  const handleClose = useCallback(() => {
    frameRef.current?.setVisible(false)
  }, [])

  const handleNavigationStateChange = (navState: WebViewNavigation) => {
    console.log('[XIAOAI][login] page_nav_state_change:', navState.url)
    setIsLoading(false)
  }

  const handleLoadStart = () => {
    setIsLoading(true)
  }

  const handleLoadEnd = () => {
    setIsLoading(false)
  }

  const handleStsLoadStart = (navState: any) => {}

  const handleWebViewMessage = (event: any) => {
    if (webViewPhase !== 'serviceLogin') return
    const data: string = event?.nativeEvent?.data || ''
    if (data.startsWith('SL:')) {
      const text = data.slice(3)
      if (slResolveRef.current) {
        const r = slResolveRef.current
        slResolveRef.current = null
        r(text)
      }
    }
  }

  const handleStsLoadEnd = (navState?: any) => {
    if (webViewPhase === 'serviceLogin') {
      const js = `window.ReactNativeWebView.postMessage('SL:' + (document.body ? document.body.innerText : (document.documentElement ? document.documentElement.innerText : '')));`
      stsWebViewRef.current?.injectJavaScript(js)
      return
    }
    if (stsResolveRef.current) {
      const r = stsResolveRef.current
      stsResolveRef.current = null
      r()
    }
  }

  const handleStsError = (err: any) => {
    log.error(
      `XIAOAI webview_error stage=${webViewPhase} url=${err?.nativeEvent?.url} reason=${err?.nativeEvent?.description || 'unknown'}`
    )
    if (webViewPhase === 'serviceLogin') {
      if (slRejectRef.current) {
        const r = slRejectRef.current
        slRejectRef.current = null
        r(new Error(err?.nativeEvent?.description || 'serviceLogin WebView error'))
      }
      return
    }
    if (stsResolveRef.current) {
      const r = stsResolveRef.current
      stsResolveRef.current = null
      r()
    }
  }

  const fetchServiceToken = async (userId: string): Promise<void> => {
    const slText = await new Promise<string>((resolve, reject) => {
      slResolveRef.current = resolve
      slRejectRef.current = reject
      setWebViewPhase('serviceLogin')
      setServiceLoginUrl(SL_URL)
    })
    const s = slText.indexOf('{')
    const e = slText.lastIndexOf('}')
    if (s < 0 || e < 0) throw new Error('serviceLogin 返回格式异常: ' + slText.slice(0, 100))
    const sl = JSON.parse(slText.slice(s, e + 1))
    if (sl.code !== 0) throw new Error('serviceLogin 失败: ' + (sl.message || sl.code))
    const { location } = sl
    const nonceMatch = slText.match(/"nonce"\s*:\s*(-?\d+)/)
    const nonceStr = nonceMatch ? nonceMatch[1] : String((sl as any).nonce)
    const ssecMatch = slText.match(/"ssecurity"\s*:\s*"([^"]+)"/)
    const ssecStr = ssecMatch ? ssecMatch[1] : (sl as any).ssecurity
    if (!nonceStr || !ssecStr) {
      throw new Error(
        'serviceLogin 响应缺少 nonce/ssecurity，说明 UA/ Cookie 组合仍触发了第一阶段响应'
      )
    }

    const nsec = `nonce=${nonceStr}&${ssecStr}`
    const clientSign = CryptoJS.enc.Base64.stringify(CryptoJS.SHA1(nsec))
    const stsUrl = `${location}&clientSign=${encodeURIComponent(clientSign).replace(/%2F/g, '/')}`

    await new Promise<void>((resolve) => {
      stsResolveRef.current = resolve
      setWebViewPhase('sts')
      setStsUrl(stsUrl)
    })
  }

  const handleGetCookie = async (silent = false): Promise<boolean> => {
    console.log('[XIAOAI][login] manual_cookie_fetch')
    if (!webViewRef.current) return false

    try {
      const cookies = await CookieManager.get(LOGIN_URL, true)
      const cookieString = Object.values(cookies)
        .map((c) => `${c.name}=${c.value}`)
        .join('; ')
      console.log('[XIAOAI][login] cookie_manager_captured:', cookieString)

      if (!cookieString || cookieString.length < 10) {
        if (!silent) toast(t('cookie_missing_relogin'))
        return false
      }
      if (!/passToken=/.test(cookieString) || !/userId=/.test(cookieString)) {
        if (!silent) toast(t('cookie_fields_missing'))
        return false
      }

      const userId = (cookies as any)['userId']?.value || ''
      try {
        await fetchServiceToken(userId)
      } catch (e) {
        log.error(
          `XIAOAI service_token_fetch_failed stage=service_login reason=${e instanceof Error ? e.message : String(e)} action=continue`
        )
      }

      const stsUrls = [
        'https://api2.mina.mi.com/sts',
        'https://api2.mina.mi.com',
        'https://sts.api.io.mi.com/sts',
        'https://sts.api.io.mi.com',
        'https://mina.mi.com/sts',
        'https://mina.mi.com',
      ]
      let serviceToken = ''
      for (const u of stsUrls) {
        const c = await CookieManager.get(u, true)
        const st = (c as any)?.serviceToken?.value
        if (st && !st.startsWith('2.0&V1_passport')) {
          serviceToken = st
          if (
            u.startsWith('https://api2.mina.mi.com') ||
            u.startsWith('https://sts.api.io.mi.com') ||
            u.startsWith('https://mina.mi.com')
          )
            break
        }
      }

      if (!serviceToken) {
        updateSetting({ 'common.xiaomi_cookie': cookieString, 'common.xiaomi_service_token': '' })
        global.app_event.emit('xiaomi-cookie-set', cookieString)
        if (!silent) toast(t('xiaomi_token_failed'))
        return false
      }

      updateSetting({
        'common.xiaomi_cookie': cookieString,
        'common.xiaomi_service_token': serviceToken,
      })
      global.app_event.emit('xiaomi-cookie-set', cookieString)
      handleClose()
      if (!silent) toast(t('xiaomi_token_success'))
      return true
    } catch (err) {
      console.error('[XIAOAI][login] cookie_fetch_failed:', err)
      if (!silent) toast(t('cookie_get_failed_manual'))
      return false
    }
  }

  const handleLogout = async () => {
    console.log('[XIAOAI][login] logout_clicked')
    try {
      await clearCookiesByDomains(XIAOMI_COOKIE_DOMAINS)
      global.app_event.emit('xiaomi-cookie-set', '')
      updateSetting({ 'common.xiaomi_service_token': '' })
      toast(t('logout_success'))
      setWebUrl(LOGIN_URL)
    } catch (err) {
      console.error('[XIAOAI][login] logout_failed:', err)
      toast(t('logout_failed'))
    }
  }

  return (
    <WebLoginFrame
      ref={frameRef}
      title={t('xiaomi_login_title')}
      onClose={handleClose}
      rightAction={{ label: t('logout'), icon: 'exit', color: '#ff6900', onPress: handleLogout }}
      loading={isLoading}
      footer={
        <WebLoginFooter
          tip={t('web_cookie_tip')}
          actionLabel={t('get_cookie')}
          actionColor="#ff6900"
          onAction={handleGetCookie}
        />
      }
    >
      <WebView
        ref={webViewRef}
        source={{ uri: webUrl }}
        onNavigationStateChange={handleNavigationStateChange}
        onLoadStart={handleLoadStart}
        onLoadEnd={handleLoadEnd}
        javaScriptEnabled={true}
        sharedCookiesEnabled={true}
        userAgent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        style={styles.webView}
      />
      {webViewPhase !== 'idle' ? (
        <WebView
          ref={stsWebViewRef}
          source={{ uri: webViewPhase === 'serviceLogin' ? serviceLoginUrl : stsUrl }}
          onLoadStart={handleStsLoadStart}
          onLoadEnd={handleStsLoadEnd}
          onError={handleStsError}
          onMessage={handleWebViewMessage}
          javaScriptEnabled={true}
          sharedCookiesEnabled={true}
          userAgent={UA_MISERVICE}
          style={styles.hiddenWebView}
        />
      ) : null}
    </WebLoginFrame>
  )
})

export default XiaomiWebLoginModal

const styles = StyleSheet.create({
  webView: {
    flex: 1,
  },
  hiddenWebView: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    zIndex: -1,
  },
})
