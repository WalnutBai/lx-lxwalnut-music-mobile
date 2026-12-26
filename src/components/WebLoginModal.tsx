import { forwardRef, useImperativeHandle, useRef, useCallback } from 'react'
import { useI18n } from '@/lang'
import { StyleSheet } from 'react-native'
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview'
import { WebLoginFrame, type WebLoginFrameType } from '@/components/login/WebLoginUI'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'

import CookieManager from '@react-native-cookies/cookies'
import { getCookieField } from '@/utils/cookies'
import settingState from '@/store/setting/state'
import wyUser from '@/utils/musicSdk/wy/user'

const LOGIN_URL = 'https://music.163.com/m/login'

const hasSessionCookie = (cookie: unknown): cookie is string =>
  typeof cookie === 'string' &&
  (cookie.includes('MUSIC_U=') || cookie.includes('MUSIC_A=') || cookie.includes('S_INFO='))

export interface WebLoginModalType {
  show: () => void
}

export default forwardRef<WebLoginModalType, object>((props, ref) => {
  const t = useI18n()
  const frameRef = useRef<WebLoginFrameType>(null)
  const webViewRef = useRef<WebView>(null)
  const loggedInRef = useRef(false)
  const isCheckingRef = useRef(false)
  const isExtractingRef = useRef(false)
  /** Timestamp of the last "not logged in" prompt (every WebView navigation samples the cookie,
   * so without this throttle the toast spams). */
  const lastRejectAtRef = useRef(0)

  useImperativeHandle(ref, () => ({
    show() {
      loggedInRef.current = false
      isCheckingRef.current = false
      isExtractingRef.current = false
      frameRef.current?.setVisible(true)
    },
  }))

  const handleClose = useCallback(() => {
    frameRef.current?.setVisible(false)
  }, [])

  const validateCookie = useCallback(
    async (cookie: unknown, source: string) => {
      if (loggedInRef.current || isCheckingRef.current) {
        return
      }
      if (!hasSessionCookie(cookie)) {
        log.warn(
          `ACCOUNT cookie_rejected platform=wy stage=validate reason=invalid_param action=keep_old_cookie cookieSource=${source}`
        )
        return
      }
      const candidate = String(cookie)
      const savedCookie = settingState.setting['common.wy_cookie'] || ''
      const candidateMusicU = getCookieField(candidate, 'MUSIC_U')
      const savedMusicU = getCookieField(savedCookie, 'MUSIC_U')
      if (candidateMusicU && savedMusicU && candidateMusicU === savedMusicU) {
        return
      }
      isCheckingRef.current = true
      try {
        /*
          2026-11-05 fix for "login reported as successful inside the page without logging in":
          this used to only look for `MUSIC_U=` in the string, then emit and toast success; there
          was NO async call inside the `try`, so `catch` could never run. The WebView retains the
          previous `MUSIC_U` (or an anonymous value NetEase hands out), so an unauthenticated page
          looked logged in. Account info must now be fetched for real.
        */
        const profile = (await wyUser.getUserInfo(candidate)) as {
          userId?: number | string
          name?: string
        }
        if (!profile?.userId) throw new Error('网页里还没有登录态')
        loggedInRef.current = true
        global.app_event.emit('wy-cookie-set', candidate, 'login')
        toast(profile.name ? t('login_success_name', { name: profile.name }) : t('login_success_cookie'))
        handleClose()
      } catch (error) {
        log.warn(
          `ACCOUNT login_rejected platform=wy stage=validate reason=${
            error instanceof Error ? error.message : String(error)
          } cookieSource=${source}`
        )
        // Throttle: prompt at most once per 5s (every navigation samples the cookie again).
        const now = Date.now()
        if (now - lastRejectAtRef.current > 5000) {
          lastRejectAtRef.current = now
          toast(t('web_login_not_detected'), 'long')
        }
      } finally {
        isCheckingRef.current = false
      }
    },
    [handleClose]
  )

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      void validateCookie(event.nativeEvent.data, 'webview-message')
    },
    [validateCookie]
  )

  const extractCookies = useCallback(
    async (url: string, source: string) => {
      if (loggedInRef.current || isExtractingRef.current) {
        return
      }
      isExtractingRef.current = true
      try {
        const cookies = await CookieManager.get(url, true)
        const cookieString = Object.values(cookies)
          .map((cookie) => `${cookie.name}=${cookie.value}`)
          .join('; ')
        await validateCookie(cookieString, source)
      } catch (error) {
        log.error(
          `ACCOUNT cookie_read_failed platform=wy stage=extract reason=unknown cookieSource=${source} url=${url}`,
          error
        )
      } finally {
        isExtractingRef.current = false
      }
    },
    [validateCookie]
  )

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      void extractCookies(navState.url, 'navigation')
    },
    [extractCookies]
  )

  const injectedJavaScriptBeforeContentLoaded = `
    (function() {
      if (window.__lxNeteaseLoginTouchPatch) return true;
      window.__lxNeteaseLoginTouchPatch = true;

      var originalAddEventListener = EventTarget.prototype.addEventListener;
      EventTarget.prototype.addEventListener = function(type, listener, options) {
        var isCapture = options === true || !!(options && options.capture);
        var isBodyTouchMove = type === 'touchmove' && isCapture && (this === document || this === document.body);
        if (isBodyTouchMove && typeof listener === 'function') {
          var wrappedListener = function(event) {
            var yidun = document.querySelector('.yidun');
            if (yidun && !yidun.contains(event.target)) return;
            return listener.call(this, event);
          };
          return originalAddEventListener.call(this, type, wrappedListener, options);
        }
        return originalAddEventListener.call(this, type, listener, options);
      };

      var touchStartX = 0;
      var touchStartY = 0;

      document.addEventListener('touchstart', function(event) {
        if (!event.touches || event.touches.length !== 1) return;
        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
      }, true);

      document.addEventListener('touchend', function(event) {
        if (!event.changedTouches || event.changedTouches.length !== 1) return;
        var touch = event.changedTouches[0];
        if (Math.abs(touch.clientX - touchStartX) > 8 || Math.abs(touch.clientY - touchStartY) > 8) return;

        var target = event.target;
        if (!target || !target.closest) return;
        if (target.closest('a[href*="official-terms"]')) return;

        var clickable = target.closest('span,label');
        if (!clickable) return;

        var terms = clickable.parentElement;
        if (
          !terms ||
          !terms.textContent ||
          terms.textContent.indexOf('同意') === -1 ||
          !terms.querySelector('a[href*="official-terms"]')
        ) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        clickable.dispatchEvent(new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          view: window,
        }));
      }, true);

      return true;
    })();
  `
  const injectedJavaScript = `true;`

  return (
    <WebLoginFrame ref={frameRef} title={t('wy_web_login_title')} onClose={handleClose}>
      <WebView
        ref={webViewRef}
        source={{ uri: LOGIN_URL }}
        style={styles.webView}
        onMessage={handleMessage}
        injectedJavaScriptBeforeContentLoaded={injectedJavaScriptBeforeContentLoaded}
        injectedJavaScript={injectedJavaScript}
        onNavigationStateChange={handleNavigationStateChange}
        onLoadEnd={(event) => {
          void extractCookies(event.nativeEvent.url, 'load-end')
        }}
        userAgent="Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
      />
    </WebLoginFrame>
  )
})

const styles = StyleSheet.create({
  webView: {
    flex: 1,
  },
})
