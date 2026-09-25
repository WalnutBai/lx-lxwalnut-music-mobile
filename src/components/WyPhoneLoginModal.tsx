import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import WebView from 'react-native-webview'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { Icon } from '@/components/common/Icon'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { httpFetch } from '@/utils/request'
import wyApi from '@/utils/musicSdk/wy/user'
import RNFetchBlob from 'rn-fetch-blob'

export interface WyPhoneLoginModalType {
  show: () => void
}

const SEND_CAPTCHA_URL = 'https://music.163.com/api/sms/captcha/sent'
const LOGIN_URL = 'https://music.163.com/api/w/login/cellphone'

// 网易风控（IP 级人机验证）判定：接口返回 code -462 且带 verifyType/url。
// verifyType 40 = 人机验证（滑块等，走 st.music.163.com/encrypt-pages 页面）；
// 其他 verifyType（如 20=绑定手机/短信验证）非滑块可解，按普通错误提示。
// 验证机制：打开 data.url（网易官方验证页，内嵌易盾滑块）→ 用户完成 → 页面把
// 滑块结果 POST 到 frontrisk/verify/check 绑定 verifyToken → 服务端标记通过 →
// App 侧重试原请求即可。无需本地保存任何验证凭证。
const isWyRiskVerifyRequired = (body: unknown): string | null => {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.code !== -462) return null
  const data = b.data as Record<string, unknown> | undefined
  if (!data?.url || data.verifyType !== 40) return null
  return String(data.url)
}

// 注入验证页：检测「验证通过」信号。
// ① 拦截 XHR：验证提交接口 frontrisk/verify/check 响应含 code 200 即成功（主信号，
//    页面用 axios/XHR 提交滑块结果）；② 兜底轮询页面文本「验证成功」。
const VERIFY_DETECT_JS = `
(function() {
  var sent = false
  function notify() {
    if (sent) return
    sent = true
    window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'ok' }))
  }
  var origOpen = XMLHttpRequest.prototype.open
  var origSend = XMLHttpRequest.prototype.send
  XMLHttpRequest.prototype.open = function(m, u) {
    this.__wyVerifyUrl = String(u || '')
    return origOpen.apply(this, arguments)
  }
  XMLHttpRequest.prototype.send = function() {
    var xhr = this
    xhr.addEventListener('load', function() {
      try {
        var url = xhr.__wyVerifyUrl || (xhr.responseURL || '')
        if (url.indexOf('frontrisk/verify/check') < 0) return
        var text = typeof xhr.responseText === 'string' ? xhr.responseText : ''
        if (text.indexOf('"code":200') >= 0) notify()
      } catch (e) {}
    })
    return origSend.apply(this, arguments)
  }
  setInterval(function() {
    try {
      if (document.body && document.body.innerText.indexOf('验证成功') >= 0) notify()
    } catch (e) {}
  }, 500)
  true
})()
`

// 网易手机号登录的凭证获取（对齐网易新登录接口 /api/w/login/cellphone）：
// - 新接口不再通过 Set-Cookie 下发 MUSIC_U，而是在响应体的 `token` 字段返回（其值即 MUSIC_U，形如 00D55329...）。
// - Set-Cookie 只下发 __csrf。
// 因此 MUSIC_U 从响应体 token 取，__csrf 从 Set-Cookie 取，拼成 cookie 字符串。
// 接口参数与加密方式对齐上游原生 App（Yuanma/music 的 NeteaseDirectInterceptor）：
// 发码走 /api/sms/captcha/sent（明文 form + secrete），登录走 /api/w/login/cellphone（明文 form + type/https/captcha）。
const extractLoginCookie = (body: Record<string, unknown>, setCookie: string): string => {
  const token = (body?.token as string) || ''
  const csrf = ((setCookie || '').match(/__csrf=([^;]+)/) || [])[1] || ''
  if (!token) return ''
  return `MUSIC_U=${token}; __csrf=${csrf}`
}

export default forwardRef<WyPhoneLoginModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const [phone, setPhone] = useState('')
  const [captcha, setCaptcha] = useState('')
  const [sending, setSending] = useState(false)
  const [logging, setLogging] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [verifyUrl, setVerifyUrl] = useState<string | null>(null)
  const timer = useRef<NodeJS.Timeout | null>(null)
  const pendingActionRef = useRef<'captcha' | 'login' | null>(null)
  const sendCaptchaRef = useRef<() => void>(() => {})
  const loginRef = useRef<() => void>(() => {})

  useImperativeHandle(
    ref,
    () => ({
      show: () => {
        // 与酷狗登录弹窗一致：重新打开时把 UI 状态全部复位。
        // 尤其是 cooldown —— 关闭弹窗只清了定时器，若不复位，「获取验证码」会永远停在倒计时不可点。
        if (timer.current) {
          clearInterval(timer.current)
          timer.current = null
        }
        setPhone('')
        setCaptcha('')
        setSending(false)
        setLogging(false)
        setCooldown(0)
        setVerifyUrl(null)
        pendingActionRef.current = null
        modalRef.current?.setVisible(true)
      },
    }),
    []
  )
  useEffect(
    () => () => {
      clearInterval(timer.current)
      timer.current = null
    },
    []
  )

  const handleClose = useCallback(() => {
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }
    pendingActionRef.current = null
    setVerifyUrl(null)
    modalRef.current?.setVisible(false)
  }, [])

  // 验证页消息：滑块通过（check 接口 200 / 页面文本「验证成功」）→ 重试被风控拦下的原操作
  const handleVerifyMsg = useCallback((event: { nativeEvent: { data: string } }) => {
    try {
      const data = JSON.parse(event.nativeEvent.data)
      if (data.type === 'ok') {
        const action = pendingActionRef.current
        pendingActionRef.current = null
        setVerifyUrl(null)
        if (!action) return
        log.info('ACCOUNT wy_risk_verify_passed', action)
        toast('验证成功，正在继续...')
        if (action === 'captcha') sendCaptchaRef.current()
        else loginRef.current()
      }
    } catch {
      /* 非法消息忽略 */
    }
  }, [])

  const handleVerifyCancel = useCallback(() => {
    pendingActionRef.current = null
    setVerifyUrl(null)
    toast('已取消验证')
  }, [])

  const sendCaptcha = useCallback(async () => {
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('ACCOUNT send_captcha_skipped platform=wy stage=validate reason=invalid_param action=input_required')
      return toast('请输入正确手机号')
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const formData = { ctcode: '86', secrete: 'music_middleuser_pclogin', cellphone: phone }
      const { body } = await httpFetch(SEND_CAPTCHA_URL, {
        method: 'post',
        headers: { Referer: 'https://music.163.com' },
        form: formData,
      }).promise
      // IP 风控：需人机验证（滑块）→ 打开网易官方验证页，完成后自动重试
      const riskUrl = isWyRiskVerifyRequired(body)
      if (riskUrl) {
        pendingActionRef.current = 'captcha'
        setVerifyUrl(riskUrl)
        return
      }
      // -462 但非滑块类验证（如需绑定手机，verifyType!=40）：弹页面也解决不了，提示官方文案
      const blockText = (body as { data?: { blockText?: string } } | undefined)?.data?.blockText
      if (typeof blockText === 'string' && blockText) throw new Error(blockText)
      if (body?.code !== 200) throw new Error(body?.msg || body?.message || '验证码发送失败')
      toast('验证码已发送')
      setCooldown(60)
      timer.current = setInterval(
        () =>
          setCooldown((n) => {
            if (n <= 1) {
              clearInterval(timer.current)
              timer.current = null
              return 0
            }
            return n - 1
          }),
        1000
      )
    } catch (error) {
      log.error('ACCOUNT send_captcha_failed platform=wy stage=send_captcha reason=unknown', error)
      toast(error instanceof Error ? error.message : '验证码发送失败', 'long')
    } finally {
      setSending(false)
    }
  }, [phone, cooldown])

  const login = useCallback(async () => {
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('ACCOUNT login_skipped platform=wy stage=validate reason=invalid_param action=input_required')
      return toast('请输入正确手机号')
    }
    if (!captcha) {
      log.warn('ACCOUNT login_skipped platform=wy stage=validate reason=invalid_param action=input_required')
      return toast('请输入验证码')
    }
    setLogging(true)
    try {
      const formBody = `type=1&https=true&phone=${encodeURIComponent(phone)}&countrycode=86&captcha=${encodeURIComponent(captcha)}&remember=true`
      const resp = await RNFetchBlob.config({ timeout: 20000 }).fetch(
        'POST',
        LOGIN_URL,
        {
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: 'https://music.163.com',
        },
        formBody
      )
      const info = resp.info()
      const headers = (info.headers || {}) as Record<string, string>
      const setCookieKey = Object.keys(headers).find((k) => k.toLowerCase() === 'set-cookie')
      const setCookie = setCookieKey ? headers[setCookieKey] : ''
      const text = await resp.text()
      let body: Record<string, unknown> = {}
      try {
        body = JSON.parse(text)
      } catch {
        /* 响应体非 JSON 时忽略，后续以 cookie 是否存在判断 */
      }
      const cookie = extractLoginCookie(body, setCookie)
      // IP 风控：需人机验证（滑块）→ 打开网易官方验证页，完成后自动重试
      const riskUrl = isWyRiskVerifyRequired(body)
      if (riskUrl) {
        pendingActionRef.current = 'login'
        setVerifyUrl(riskUrl)
        return
      }
      const loginBlockText = (body as { data?: { blockText?: string } } | undefined)?.data?.blockText
      if (typeof loginBlockText === 'string' && loginBlockText) throw new Error(loginBlockText)
      if (body?.code !== 200 || !cookie) {
        throw new Error((body?.msg as string) || (body?.message as string) || '登录失败，未获取到 Cookie')
      }
      // 校验 cookie 有效性（复用网页登录的 getUid 校验，防止拿到无效凭证）
      let uid: unknown
      try {
        uid = await wyApi.getUid(cookie)
      } catch (error) {
        log.error('ACCOUNT cookie_check_failed platform=wy stage=validate reason=unknown', error)
        throw new Error(`登录凭证校验失败：${error instanceof Error ? error.message : String(error)}`)
      }
      global.app_event.emit('wy-cookie-set', cookie)
      toast('网易云登录成功')
      handleClose()
    } catch (error) {
      log.error('ACCOUNT login_failed platform=wy reason=unknown', error)
      toast(error instanceof Error ? error.message : '登录失败', 'long')
    } finally {
      setLogging(false)
    }
  }, [captcha, phone, handleClose])

  // 重试 refs：验证页回调触发时拿到两个操作的最新闭包
  sendCaptchaRef.current = sendCaptcha
  loginRef.current = login

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor="rgba(0,0,0,0.5)">
      <View style={styles.container}>
        <View
          style={[
            styles.header,
            { height: 56 + statusBarHeight, paddingTop: statusBarHeight, backgroundColor: theme['c-content-background'] },
          ]}
        >
          <TouchableOpacity onPress={handleClose} style={styles.backBtn} activeOpacity={0.7}>
            <Icon name="chevron-left" size={26} color={theme['c-font']} />
          </TouchableOpacity>
          <Text size={18} weight="600">网易云登录</Text>
          <View style={{ width: 44 }} />
        </View>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <Text size={15} style={[styles.smsTitle, { color: theme['c-font'] }]}>
            使用手机短信验证码登录
          </Text>
          <View style={[styles.inputRow, { borderBottomColor: theme['c-border'] }]}>
            <Text size={15} color={theme['c-font']}>+86  |  </Text>
            <TextInput
              style={[styles.input, { color: theme['c-font'] }]}
              placeholder="手机号"
              placeholderTextColor={theme['c-font-label']}
              keyboardType="phone-pad"
              value={phone}
              onChangeText={setPhone}
              maxLength={11}
              editable={!logging}
            />
            {phone.length > 0 && (
              <TouchableOpacity onPress={() => setPhone('')}>
                <Icon name="close" size={18} color={theme['c-font-label']} />
              </TouchableOpacity>
            )}
          </View>
          <View style={[styles.inputRow, { borderBottomColor: theme['c-border'] }]}>
            <TextInput
              style={[styles.input, { color: theme['c-font'] }]}
              placeholder="验证码"
              placeholderTextColor={theme['c-font-label']}
              keyboardType="number-pad"
              value={captcha}
              onChangeText={setCaptcha}
              maxLength={6}
              editable={!logging}
            />
            <TouchableOpacity onPress={sendCaptcha} disabled={cooldown > 0 || sending || logging}>
              <Text size={14} color={cooldown > 0 ? theme['c-font-label'] : '#C20C0C'}>
                {cooldown > 0 ? `${cooldown}s` : sending ? '发送中...' : '获取验证码'}
              </Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: logging ? theme['c-border'] : '#C20C0C' }]}
            onPress={login}
            disabled={logging}
          >
            <Text size={16} color="#fff" weight="600">{logging ? '登录中...' : '登录'}</Text>
          </TouchableOpacity>
          <Text size={12} color={theme['c-font-label']} style={styles.smsTip}>
            手机号仅用于网易云音乐官方发送验证码与登录接口，不予保存；{'\n'}本地仅存储登录凭证。
          </Text>
        </ScrollView>

        {verifyUrl ? (
          <View style={styles.verifyOverlay}>
            <View
              style={[
                styles.verifyHeader,
                { height: 48 + statusBarHeight, paddingTop: statusBarHeight, backgroundColor: theme['c-content-background'] },
              ]}
            >
              <TouchableOpacity onPress={handleVerifyCancel} style={styles.backBtn} activeOpacity={0.7}>
                <Icon name="chevron-left" size={26} color={theme['c-font']} />
              </TouchableOpacity>
              <Text size={17} color={theme['c-font']}>安全验证</Text>
              <View style={{ width: 44 }} />
            </View>
            <WebView
              source={{ uri: verifyUrl }}
              onMessage={handleVerifyMsg}
              injectedJavaScript={VERIFY_DETECT_JS}
              style={styles.verifyWebView}
              javaScriptEnabled
              domStorageEnabled
              useWebKit
              cacheEnabled={false}
              incognito
              nestedScrollEnabled
              overScrollMode="never"
              bounces={false}
              setSupportMultipleWindows={false}
              allowsFullscreenVideo
              mediaPlaybackRequiresUserAction={false}
              allowsBackForwardNavigationGestures={false}
            />
            <Text size={12} color={theme['c-font-label']} style={styles.verifyTip}>
              完成上方安全验证后将自动继续操作
            </Text>
          </View>
        ) : null}
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  backBtn: { padding: 8, width: 44, alignItems: 'center', justifyContent: 'center' },
  smsTitle: { textAlign: 'center', marginTop: 20, marginBottom: 20, fontWeight: '500' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingVertical: 14,
    marginHorizontal: 20,
  },
  input: { flex: 1, fontSize: 15, padding: 0 },
  loginBtn: {
    marginTop: 30,
    marginHorizontal: 20,
    paddingVertical: 14,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smsTip: { textAlign: 'center', marginTop: 20, lineHeight: 18, paddingHorizontal: 20 },
  verifyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#ffffff',
  },
  verifyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f0f0f0',
  },
  verifyWebView: { flex: 1 },
  verifyTip: { textAlign: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#f0f0f0' },
})
