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

const isWyRiskVerifyRequired = (body: unknown): string | null => {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.code !== -462) return null
  const data = b.data as Record<string, unknown> | undefined
  if (!data?.url || data.verifyType !== 40) return null
  return String(data.url)
}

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
    } catch {}
  }, [])

  const handleVerifyCancel = useCallback(() => {
    pendingActionRef.current = null
    setVerifyUrl(null)
    toast('已取消验证')
  }, [])

  const sendCaptcha = useCallback(async () => {
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn(
        'ACCOUNT send_captcha_skipped platform=wy stage=validate reason=invalid_param action=input_required'
      )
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
      const riskUrl = isWyRiskVerifyRequired(body)
      if (riskUrl) {
        pendingActionRef.current = 'captcha'
        setVerifyUrl(riskUrl)
        return
      }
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
      log.warn(
        'ACCOUNT login_skipped platform=wy stage=validate reason=invalid_param action=input_required'
      )
      return toast('请输入正确手机号')
    }
    if (!captcha) {
      log.warn(
        'ACCOUNT login_skipped platform=wy stage=validate reason=invalid_param action=input_required'
      )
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
      } catch {}
      const cookie = extractLoginCookie(body, setCookie)
      const riskUrl = isWyRiskVerifyRequired(body)
      if (riskUrl) {
        pendingActionRef.current = 'login'
        setVerifyUrl(riskUrl)
        return
      }
      const loginBlockText = (body as { data?: { blockText?: string } } | undefined)?.data
        ?.blockText
      if (typeof loginBlockText === 'string' && loginBlockText) throw new Error(loginBlockText)
      if (body?.code !== 200 || !cookie) {
        throw new Error(
          (body?.msg as string) || (body?.message as string) || '登录失败，未获取到 Cookie'
        )
      }
      try {
        uid = await wyApi.getUid(cookie)
      } catch (error) {
        log.error('ACCOUNT cookie_check_failed platform=wy stage=validate reason=unknown', error)
        throw new Error(
          `登录凭证校验失败：${error instanceof Error ? error.message : String(error)}`
        )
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

  sendCaptchaRef.current = sendCaptcha
  loginRef.current = login

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor="rgba(0,0,0,0.5)">
      <View style={styles.container}>
        <View
          style={[
            styles.header,
            {
              height: 56 + statusBarHeight,
              paddingTop: statusBarHeight,
              backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
            },
          ]}
        >
          <TouchableOpacity onPress={handleClose} style={styles.backBtn} activeOpacity={0.7}>
            <Icon name="chevron-left" size={26} color={theme['c-font']} />
          </TouchableOpacity>
          <Text size={18} weight="600">
            网易云登录
          </Text>
          <View style={{ width: 44 }} />
        </View>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
          <Text size={15} style={[styles.smsTitle, { color: theme['c-font'] }]}>
            使用手机短信验证码登录
          </Text>
          <View style={[styles.inputRow, { borderBottomColor: theme['c-border'] }]}>
            <Text size={15} color={theme['c-font']}>
              +86 |{' '}
            </Text>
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
            <Text size={16} color="#fff" weight="600">
              {logging ? '登录中...' : '登录'}
            </Text>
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
                {
                  height: 48 + statusBarHeight,
                  paddingTop: statusBarHeight,
                  backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                },
              ]}
            >
              <TouchableOpacity
                onPress={handleVerifyCancel}
                style={styles.backBtn}
                activeOpacity={0.7}
              >
                <Icon name="chevron-left" size={26} color={theme['c-font']} />
              </TouchableOpacity>
              <Text size={17} color={theme['c-font']}>
                安全验证
              </Text>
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
  verifyTip: {
    textAlign: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
})
