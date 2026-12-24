import { forwardRef, useImperativeHandle, useRef, useCallback, useState } from 'react'
import { useI18n } from '@/lang'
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
import { clearManualPlatformCookie, cancelManualCookieReplacement } from '@/core/platformAccount'
import { normalizeQQCookie, readQQCookie } from '@/utils/musicSdk/tx/qqCookie'

const LOGIN_URL = 'https://y.qq.com/n/ryqq/login'

const QQ_COOKIE_DOMAINS = ['https://y.qq.com', 'https://ptlogin2.qq.com']

export interface QQWebLoginModalType {
  show: () => void
}

const QQWebLoginModal = forwardRef<QQWebLoginModalType, object>((props, ref) => {
  const t = useI18n()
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
      const cookieString = normalizeQQCookie(
        Object.values(cookies)
          .map((c) => `${c.name}=${c.value}`)
          .join('; ')
      )
      if (!cookieString || cookieString.length < 10) {
        log.warn(
          'ACCOUNT cookie_empty_detected platform=tx stage=extract reason=empty_result action=manual_retry_required'
        )
        toast(t('qq_cookie_missing'))
        return
      }
      const { musicid, musickey, skey } = readQQCookie(cookieString)
      if (!musicid || (!musickey && !skey)) {
        log.warn(
          'ACCOUNT cookie_rejected platform=tx stage=validate reason=invalid_param action=keep_old_cookie'
        )
        toast(t('qq_login_state_missing'), 'long')
        return
      }
      global.app_event.emit('tx-cookie-set', cookieString, 'web')
      toast(t('cookie_get_success'))
      handleClose()
    } catch {
      log.error('ACCOUNT cookie_read_failed platform=tx stage=extract reason=unknown')
      toast(t('cookie_get_failed_manual'))
    }
  }
  const handleLogout = async () => {
    cancelManualCookieReplacement('tx')
    try {
      await clearCookiesByDomains(QQ_COOKIE_DOMAINS)
      if (await clearManualPlatformCookie('tx') !== 'saved') throw new Error('logout failed')
      toast(t('logout_success'))
      if (webViewRef.current) webViewRef.current.reload()
    } catch {
      log.error('ACCOUNT logout_failed platform=tx stage=clear_cookie reason=unknown')
      toast(t('logout_failed'))
    }
  }

  return (
    <WebLoginFrame
      ref={frameRef}
      title={t('qq_web_login_title')}
      onClose={handleClose}
      rightAction={{ label: t('logout'), icon: 'exit', color: '#ff6b6b', onPress: handleLogout }}
      loading={isLoading}
      footer={
        <WebLoginFooter
          tip={t('web_cookie_tip')}
          actionLabel={t('get_cookie')}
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
