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
import wyApi from '@/utils/musicSdk/wy/user'
import CookieManager from '@react-native-cookies/cookies'
import { getCookieField } from '@/utils/cookies'
import settingState from '@/store/setting/state'

const LOGIN_URL = 'https://music.163.com/m/login'
const SUCCESS_URL_FLAG = 'music.163.com'

const describeCookie = (cookie: unknown) => {
  if (typeof cookie !== 'string') return { length: 0, names: [] }
  return {
    length: cookie.length,
    names: cookie
      .split(';')
      .map((part) => part.trim().split('=')[0])
      .filter(Boolean),
  }
}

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
          backgroundColor: theme['c-content-background'],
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
  const theme = useTheme()

  useImperativeHandle(ref, () => ({
    show() {
      log.info('[登录][网易][网页]打开登录页面')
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
      log.info('[登录][网易][网页]收到 Cookie 候选', {
        source,
        cookieLength: typeof cookie === 'string' ? cookie.length : 0,
        hasMusicU: typeof cookie === 'string' && cookie.includes('MUSIC_U='),
        hasMusicA: typeof cookie === 'string' && cookie.includes('MUSIC_A='),
      })
      if (loggedInRef.current || isCheckingRef.current) {
        log.info('[登录][网易][网页]跳过 Cookie 校验', {
          reason: loggedInRef.current ? '已登录' : '正在校验',
        })
        return
      }
      if (!hasSessionCookie(cookie)) {
        log.warn('[登录][网易][网页]Cookie 候选不含有效会话字段', { source })
        return
      }
      // ⚠️ 防止「打开一次登录页就把已保存的好 CK 覆盖掉」。
      // 本页面在 onLoadEnd / 每次导航都会读 jar 并校验，只要 jar 里有可用会话就会写回设置。
      // 但 jar 里的串与原始 CK 不一定等价（字段可能更少），反复覆盖会让 CK 越写越差，
      // 之后请求失败又被判成「已过期」。所以：会话与已保存的相同就什么都不做。
      const candidate = String(cookie)
      const savedCookie = settingState.setting['common.wy_cookie'] || ''
      const candidateMusicU = getCookieField(candidate, 'MUSIC_U')
      const savedMusicU = getCookieField(savedCookie, 'MUSIC_U')
      if (candidateMusicU && savedMusicU && candidateMusicU === savedMusicU) {
        log.info('[登录][网易][网页]读到的会话与已保存的相同，跳过覆盖', {
          source,
          musicULength: candidateMusicU.length,
        })
        return
      }
      isCheckingRef.current = true
      try {
        const uid = await wyApi.getUid(cookie)
        log.info('[登录][网易][网页]Cookie 校验成功', { source, uid: String(uid) })
        loggedInRef.current = true
        global.app_event.emit('wy-cookie-set', candidate)
        toast('登录成功，已自动获取Cookie！')
        handleClose()
      } catch (error) {
        log.error('[登录][网易][网页]Cookie 校验失败', { source, error })
        toast(`网易登录验证失败：${error instanceof Error ? error.message : String(error)}`, 'long')
      } finally {
        isCheckingRef.current = false
      }
    },
    [handleClose]
  )

  const handleMessage = useCallback(
    (event: WebViewMessageEvent) => {
      log.info('[登录][网易][网页]收到 WebView 消息', {
        dataLength: event.nativeEvent.data?.length || 0,
      })
      void validateCookie(event.nativeEvent.data, 'webview-message')
    },
    [validateCookie]
  )

  const extractCookies = useCallback(
    async (url: string, source: string) => {
      log.info('[登录][网易][网页]开始读取 WebView Cookie', { source, url })
      if (loggedInRef.current || isExtractingRef.current) {
        log.info('[登录][网易][网页]跳过 Cookie 读取', {
          reason: loggedInRef.current ? '已登录' : '正在读取',
        })
        return
      }
      isExtractingRef.current = true
      try {
        const cookies = await CookieManager.get(url, true)
        const cookieString = Object.values(cookies)
          .map((cookie) => `${cookie.name}=${cookie.value}`)
          .join('; ')
        log.info('[登录][网易][网页]WebView Cookie 读取完成', {
          source,
          cookieCount: Object.keys(cookies).length,
          cookieLength: cookieString.length,
        })
        await validateCookie(cookieString, source)
      } catch (error) {
        log.error('[登录][网易][网页]WebView Cookie 读取失败', { source, url, error })
      } finally {
        isExtractingRef.current = false
      }
    },
    [validateCookie]
  )

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      log.info('[登录][网易][网页]页面导航', { url: navState.url })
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
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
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
