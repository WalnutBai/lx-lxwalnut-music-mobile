import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useI18n } from '@/lang'
import { weapi } from '@/utils/musicSdk/wy/utils/crypto.js'
import Modal, { type ModalType } from '@/components/common/Modal'
import {
  LoginButton,
  LoginCard,
  LoginCodeButton,
  LoginField,
  LoginPage,
  LoginScroll,
  LoginTip,
  LoginVerifyOverlay,
} from '@/components/login/PhoneLoginUI'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { httpFetch } from '@/utils/request'
import wyApi from '@/utils/musicSdk/wy/user'
import RNFetchBlob from 'rn-fetch-blob'

export interface WyPhoneLoginModalType {
  show: () => void
}

const SEND_CAPTCHA_URL = 'https://music.163.com/weapi/sms/captcha/sent'
const LOGIN_URL = 'https://music.163.com/weapi/w/login/cellphone'

const isWyRiskVerifyRequired = (body: unknown): string | null => {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  if (b.code !== -462) return null
  const data = b.data as Record<string, unknown> | undefined
  if (!data?.url || data.verifyType !== 40) return null
  return String(data.url)
}

export const VERIFY_DETECT_JS = `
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
  const t = useI18n()
  const modalRef = useRef<ModalType>(null)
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
        toast(t('verify_success_continuing'))
        if (action === 'captcha') sendCaptchaRef.current()
        else loginRef.current()
      }
    } catch {}
  }, [])

  const handleVerifyCancel = useCallback(() => {
    pendingActionRef.current = null
    setVerifyUrl(null)
    toast(t('verify_canceled'))
  }, [])

  const sendCaptcha = useCallback(async () => {
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn(
        'ACCOUNT send_captcha_skipped platform=wy stage=validate reason=invalid_param action=input_required'
      )
      return toast(t('phone_invalid'))
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const formData = weapi({ ctcode: '86', secrete: 'music_middleuser_pclogin', cellphone: phone })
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
      toast(t('code_sent'))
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
      return toast(t('phone_invalid'))
    }
    if (!captcha) {
      log.warn(
        'ACCOUNT login_skipped platform=wy stage=validate reason=invalid_param action=input_required'
      )
      return toast(t('code_required'))
    }
    setLogging(true)
    try {
      const encrypted = weapi({
        type: '1',
        https: 'true',
        phone,
        countrycode: '86',
        captcha,
        remember: 'true',
        secureCaptcha: '',
      })
      const formBody = `params=${encodeURIComponent(encrypted.params)}&encSecKey=${encodeURIComponent(encrypted.encSecKey)}`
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
        // Validate before installing the new credential.
        await wyApi.getUid(cookie)
      } catch (error) {
        log.error('ACCOUNT cookie_check_failed platform=wy stage=validate reason=unknown', error)
        throw new Error(
          `登录凭证校验失败：${error instanceof Error ? error.message : String(error)}`
        )
      }
      global.app_event.emit('wy-cookie-set', cookie, 'login')
      toast(t('login_success_platform', { name: t('platform_netease_music') }))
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
      <LoginPage title={t('login_title_platform', { name: t('platform_netease_music') })} onClose={handleClose}>
        <LoginScroll>
          <LoginCard title={t('login_phone_method')}>
            <LoginField
              prefix="+86"
              value={phone}
              onChangeText={setPhone}
              onClearText={() => setPhone('')}
              clearBtn
              placeholder={t('phone_placeholder')}
              keyboardType="phone-pad"
              maxLength={11}
              editable={!logging}
            />
            <LoginField
              value={captcha}
              onChangeText={setCaptcha}
              placeholder={t('code_placeholder')}
              keyboardType="number-pad"
              maxLength={6}
              editable={!logging}
              accessory={
                <LoginCodeButton
                  onPress={sendCaptcha}
                  disabled={cooldown > 0 || sending || logging}
                >
                  {cooldown > 0 ? `${cooldown}s` : sending ? t('sending') : t('get_code')}
                </LoginCodeButton>
              }
            />
          </LoginCard>
          <LoginButton label={logging ? t('logging_in') : t('login')} disabled={logging} onPress={login} />
          <LoginTip>{t('phone_only_tip')}</LoginTip>
        </LoginScroll>
        {verifyUrl ? (
          <LoginVerifyOverlay
            source={{ uri: verifyUrl }}
            onClose={handleVerifyCancel}
            onMessage={handleVerifyMsg}
            webViewProps={{
              injectedJavaScript: VERIFY_DETECT_JS,
              allowsFullscreenVideo: true,
              mediaPlaybackRequiresUserAction: false,
              allowsBackForwardNavigationGestures: false,
            }}
            hint={t('verify_hint_auto_continue')}
          />
        ) : null}
      </LoginPage>
    </Modal>
  )
})
