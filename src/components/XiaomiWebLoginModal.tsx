import { forwardRef, useImperativeHandle, useRef, useCallback, useEffect, useState } from 'react'
import { View, StyleSheet, TouchableOpacity, Animated } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import WebView, { type WebViewNavigation } from 'react-native-webview'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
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

const Header = ({ onClose, onLogout }: { onClose: () => void; onLogout: () => void }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  return (
    <View
      style={[
        styles.header,
        {
          height: 56 + statusBarHeight,
          paddingTop: statusBarHeight,
          backgroundColor: theme['c-page-base'],
          borderBottomColor: theme['c-border-background'],
        },
      ]}
    >
      <TouchableOpacity onPress={onClose} style={styles.backButton} activeOpacity={0.7}>
        <Icon name="chevron-left" size={26} color={theme['c-font']} />
      </TouchableOpacity>
      <Text size={18} weight="600">
        小米账号登录
      </Text>
      <TouchableOpacity onPress={onLogout} style={styles.logoutButton} activeOpacity={0.8}>
        <Icon name="exit" size={14} color="#ffffff" />
        <Text size={14} color="#ffffff" weight="500">
          退出登录
        </Text>
      </TouchableOpacity>
    </View>
  )
}

const LoadingSpinner = () => {
  const spinAnim = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.loop(
      Animated.timing(spinAnim, {
        toValue: 1,
        duration: 1000,
        useNativeDriver: true,
      })
    ).start()
  }, [spinAnim])

  const spin = spinAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  })

  return <Animated.View style={[styles.loadingSpinner, { transform: [{ rotate: spin }] }]} />
}

const XiaomiWebLoginModal = forwardRef<XiaomiWebLoginModalType, object>((props, ref) => {
  const modalRef = useRef<ModalType>(null)
  const webViewRef = useRef<WebView>(null)
  const stsWebViewRef = useRef<WebView>(null)
  const stsResolveRef = useRef<(() => void) | null>(null)
  const slResolveRef = useRef<((text: string) => void) | null>(null)
  const slRejectRef = useRef<((e: Error) => void) | null>(null)
  const theme = useTheme()
  const [isLoading, setIsLoading] = useState(true)
  const [webUrl, setWebUrl] = useState(LOGIN_URL)
  const [stsUrl, setStsUrl] = useState('')
  const [webViewPhase, setWebViewPhase] = useState<'idle' | 'serviceLogin' | 'sts'>('idle')
  const [serviceLoginUrl, setServiceLoginUrl] = useState('')

  useImperativeHandle(ref, () => ({
    show() {
      setIsLoading(true)
      modalRef.current?.setVisible(true)
      setWebUrl(LOGIN_URL)
      setStsUrl('')
      setServiceLoginUrl('')
      setWebViewPhase('idle')
    },
    refresh: () => handleGetCookie(true),
  }))

  const handleClose = useCallback(() => {
    modalRef.current?.setVisible(false)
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
        if (!silent) toast('未获取到Cookie，可能是尚未登录成功，请重新登录')
        return false
      }
      if (!/passToken=/.test(cookieString) || !/userId=/.test(cookieString)) {
        if (!silent) toast('Cookie 缺少必要字段，请确认已登录成功后再获取')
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
        if (!silent) toast('已保存账号 Cookie，但 MiNA serviceToken 获取失败，音箱控制暂不可用')
        return false
      }

      updateSetting({
        'common.xiaomi_cookie': cookieString,
        'common.xiaomi_service_token': serviceToken,
      })
      global.app_event.emit('xiaomi-cookie-set', cookieString)
      handleClose()
      if (!silent) toast('登录成功，已获取 MiNA serviceToken')
      return true
    } catch (err) {
      console.error('[XIAOAI][login] cookie_fetch_failed:', err)
      if (!silent) toast('Cookie获取失败，请手动输入')
      return false
    }
  }

  const handleLogout = async () => {
    console.log('[XIAOAI][login] logout_clicked')
    try {
      await clearCookiesByDomains(XIAOMI_COOKIE_DOMAINS)
      global.app_event.emit('xiaomi-cookie-set', '')
      updateSetting({ 'common.xiaomi_service_token': '' })
      toast('已退出登录')
      setWebUrl(LOGIN_URL)
    } catch (err) {
      console.error('[XIAOAI][login] logout_failed:', err)
      toast('退出登录失败')
    }
  }

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor={theme['c-page-base']}>
      <View style={[styles.container, { backgroundColor: theme['c-page-base'] }]}>
        <Header onClose={handleClose} onLogout={handleLogout} />
        <View style={styles.webViewContainer}>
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
          {isLoading && (
            <View style={styles.loadingOverlay}>
              <LoadingSpinner />
              <Text size={14} style={{ color: theme['c-font-label'], marginTop: 12 }}>
                正在加载登录页面...
              </Text>
            </View>
          )}
        </View>
        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme['c-page-base'],
              borderTopColor: theme['c-border-background'],
            },
          ]}
        >
          <View style={[styles.footerCard, { backgroundColor: '#fff5f5', borderColor: '#ffd6d6' }]}>
            <Icon name="help" size={14} color="#ff6b6b" />
            <Text style={[styles.tip, { color: '#ff6b6b' }]} size={13}>
              请等待登录完全完成后再获取Cookie，否则会获取失败（约等待3秒）
            </Text>
          </View>
          <TouchableOpacity
            onPress={handleGetCookie}
            style={[styles.getCookieBtn, { backgroundColor: '#ff6900' }]}
            activeOpacity={0.8}
          >
            <Text size={16} color="#ffffff" weight="600">
              获取Cookie
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  )
})

export default XiaomiWebLoginModal

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  backButton: {
    padding: 8,
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: '#ff6900',
    borderRadius: 16,
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  webViewContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
    position: 'relative',
  },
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
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    zIndex: 100,
  },
  loadingSpinner: {
    width: 40,
    height: 40,
    borderWidth: 3,
    borderColor: '#e8e8e8',
    borderTopColor: '#ff6900',
    borderRadius: 20,
  },
  footer: {
    padding: 16,
    gap: 12,
    borderTopWidth: 1,
  },
  footerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: '#fff5f5',
  },
  tip: {
    flex: 1,
  },
  getCookieBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#ff6900',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
})
