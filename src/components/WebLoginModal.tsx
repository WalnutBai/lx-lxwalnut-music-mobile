import { forwardRef, useImperativeHandle, useRef, useCallback } from 'react'
import { View, StyleSheet, TouchableOpacity } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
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

const Header = ({ onClose }: { onClose: () => void }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  return (
    <View
      style={[
        styles.header,
        {
          height: 50 + statusBarHeight,
          paddingTop: statusBarHeight,
          backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
        },
      ]}
    >
      <TouchableOpacity onPress={onClose} style={styles.backButton}>
        <Icon name="chevron-left" size={24} color={theme['c-font']} />
      </TouchableOpacity>
      <Text size={18}>网易云网页登录</Text>
      <View style={styles.backButton} />
    </View>
  )
}

export default forwardRef<WebLoginModalType, object>((props, ref) => {
  const modalRef = useRef<ModalType>(null)
  const webViewRef = useRef<WebView>(null)
  const loggedInRef = useRef(false)
  const isCheckingRef = useRef(false)
  const isExtractingRef = useRef(false)
  /** Timestamp of the last "not logged in" prompt (every WebView navigation samples the cookie,
   * so without this throttle the toast spams). */
  const lastRejectAtRef = useRef(0)
  const theme = useTheme()

  useImperativeHandle(ref, () => ({
    show() {
      loggedInRef.current = false
      isCheckingRef.current = false
      isExtractingRef.current = false
      modalRef.current?.setVisible(true)
    },
  }))

  const handleClose = useCallback(() => {
    modalRef.current?.setVisible(false)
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
        global.app_event.emit('wy-cookie-set', candidate)
        toast(`登录成功${profile.name ? `：${profile.name}` : '，已自动获取Cookie'}！`)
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
          toast('网页里尚未检测到登录状态，请先在页面里完成登录', 'long')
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
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false}>
      {}
      <View
        style={[
          styles.container,
          { backgroundColor: theme['c-music-bar'] || theme['c-page-base'] },
        ]}
      >
        <Header onClose={handleClose} />
        <WebView
          ref={webViewRef}
          source={{ uri: LOGIN_URL }}
          onMessage={handleMessage}
          injectedJavaScriptBeforeContentLoaded={injectedJavaScriptBeforeContentLoaded}
          injectedJavaScript={injectedJavaScript}
          onNavigationStateChange={handleNavigationStateChange}
          onLoadEnd={(event) => {
            void extractCookies(event.nativeEvent.url, 'load-end')
          }}
          userAgent="Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
        />
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#eee',
  },
  backButton: {
    padding: 5,
    width: 40,
  },
})
