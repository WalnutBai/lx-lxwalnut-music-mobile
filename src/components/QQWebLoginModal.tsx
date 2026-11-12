import { forwardRef, useImperativeHandle, useRef, useCallback, useState } from 'react'
import { StyleSheet } from 'react-native'
import WebView, { type WebViewNavigation } from 'react-native-webview'
import {
  WebLoginFooter,
  WebLoginFrame,
  type WebLoginFrameType,
} from '@/components/login/WebLoginUI'
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import CookieManager from '@react-native-cookies/cookies'
import { clearCookiesByDomains } from '@/utils/cookies'

const LOGIN_URL = 'https://y.qq.com/n/ryqq/login'

const QQ_COOKIE_DOMAINS = ['https://y.qq.com', 'https://ptlogin2.qq.com']

const QQ_SESSION_FIELDS = ['qqmusic_key', 'qm_keyst', 'p_skey', 'skey']

const hasQQSession = (cookie: string) => {
  if (!cookie) return false
  const hasUin = /(?:^|;\s*)(?:uin|qqmusic_uin|wxuin)=/.test(cookie)
  const hasKey = QQ_SESSION_FIELDS.some((field) => new RegExp(`(?:^|;\\s*)${field}=`).test(cookie))
  return hasUin && hasKey
}

export interface QQWebLoginModalType {
  show: () => void
}

const QQWebLoginModal = forwardRef<QQWebLoginModalType, object>((props, ref) => {
  const frameRef = useRef<WebLoginFrameType>(null)
  const webViewRef = useRef<WebView>(null)
  const [isLoading, setIsLoading] = useState(true)

  useImperativeHandle(ref, () => ({
    show() {
      setIsLoading(true)
      frameRef.current?.setVisible(true)
    },
  }))
  const handleClose = useCallback(() => {
    frameRef.current?.setVisible(false)
  }, [])
  const handleNavigationStateChange = (_navState: WebViewNavigation) => {
    setIsLoading(false)
  }
  const handleLoadStart = () => {
    setIsLoading(true)
  }
  const handleLoadEnd = () => {
    setIsLoading(false)
  }

  const handleGetCookie = async () => {
    if (!webViewRef.current) {
      log.warn(
        'ACCOUNT cookie_read_failed platform=tx stage=extract reason=unknown action=manual_retry_required'
      )
      return
    }
    try {
      const cookies = await CookieManager.get(LOGIN_URL, true)
      const cookieString = Object.values(cookies)
        .map((c) => `${c.name}=${c.value}`)
        .join('; ')
      if (!cookieString || cookieString.length < 10) {
        log.warn(
          'ACCOUNT cookie_empty_detected platform=tx stage=extract reason=empty_result action=manual_retry_required'
        )
        toast('未获取到Cookie，请确认QQ登录已完成后重试')
        return
      }
      if (!hasQQSession(cookieString)) {
        log.warn(
          'ACCOUNT cookie_rejected platform=tx stage=validate reason=invalid_param action=keep_old_cookie'
        )
        toast('未检测到 QQ 登录态，请等登录完全完成（约 3 秒）后再点获取Cookie', 'long')
        return
      }
      global.app_event.emit('tx-cookie-set', cookieString)
      toast('Cookie获取成功！')
      handleClose()
    } catch (err) {
      log.error('ACCOUNT cookie_read_failed platform=tx stage=extract reason=unknown', err)
      toast('Cookie获取失败，请手动输入')
    }
  }
  const handleLogout = async () => {
    try {
      await clearCookiesByDomains(QQ_COOKIE_DOMAINS)
      global.app_event.emit('tx-cookie-set', '')
      toast('已退出登录')
      if (webViewRef.current) webViewRef.current.reload()
    } catch (err) {
      log.error('ACCOUNT logout_failed platform=tx stage=clear_cookie reason=unknown', err)
      toast('退出登录失败')
    }
  }

  return (
    <WebLoginFrame
      ref={frameRef}
      title="QQ音乐网页登录"
      onClose={handleClose}
      rightAction={{ label: '退出登录', icon: 'exit', color: '#ff6b6b', onPress: handleLogout }}
      loading={isLoading}
      footer={
        <WebLoginFooter
          tip="请等待登录完全完成后再获取Cookie，否则会获取错误（约等待3秒）"
          actionLabel="获取Cookie"
          actionColor="#1677ff"
          onAction={handleGetCookie}
        />
      }
    >
      <WebView
        ref={webViewRef}
        source={{ uri: LOGIN_URL }}
        onNavigationStateChange={handleNavigationStateChange}
        onLoadStart={handleLoadStart}
        onLoadEnd={handleLoadEnd}
        userAgent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        style={styles.webView}
      />
    </WebLoginFrame>
  )
})

export default QQWebLoginModal

const styles = StyleSheet.create({
  webView: {
    flex: 1,
  },
})
