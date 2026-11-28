import { forwardRef, useCallback, useImperativeHandle, useRef, useState, useEffect } from 'react'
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
import { log } from '@/utils/log'
import { toast } from '@/utils/tools'
import {
  createQQDevice,
  getQQQimei,
  loginQQPhone,
  qqCredentialToCookie,
  sendQQPhoneCode,
  type QQDevice,
  type QQQimei,
} from '@/utils/musicSdk/tx/login'

export interface QQPhoneLoginModalType {
  show: () => void
}

const buildCaptchaHtml = (captchaPageUrl: string) => {
  const urlJson = JSON.stringify(captchaPageUrl)
  return `<!DOCTYPE html><html><head>
<meta charset="UTF-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=0,viewport-fit=cover"/>
<title>安全验证</title>
<script src="https://y.qq.com/lib/commercial/h5/music-2.3.0.min.js"></script>
<script>
(function(){
  function stub(){
    try{
      if (window.Music && window.Music.client) {
        window.Music.client.open = function(){};
        window.Music.client.close = function(){};
        if (window.Music.browser) window.Music.browser.weixin = false;
        return;
      }
    }catch(e){}
    setTimeout(stub, 50);
  }
  stub();
})();
</script>
<link rel="stylesheet" href="https://y.qq.com/music/safety-web/safety-captcha/index.css"/>
<style>html,body{margin:0;padding:0}#captcha-wrapper{width:100%;height:100%}</style>
</head><body>
<div id="captcha-wrapper"></div>
<script src="https://y.qq.com/music/safety-web/safety-captcha/index.js"></script>
<script>
(function(){
  var done = false;
  function sweep(){
    try{
      var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
      var node;
      while ((node = walker.nextNode())) {
        if (/打开[^。]{0,8}QQ|QQ音乐[^。]{0,4}客户端|跳转到QQ音乐|下载[^。]{0,6}客户端/.test(node.nodeValue || '')) {
          if (node.parentElement) node.parentElement.style.display = 'none';
        }
      }
    }catch(e){}
  }
  setInterval(sweep, 800);
  function notify(){
    if (done) return;
    done = true;
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage('captchaDone');
  }
  try {
    new window.SafetyCaptcha({
      fullScreenShow: true,
      verifyUrl: ${urlJson},
      callback: function(){ sweep(); notify(); },
      initiativeCloseCb: function(){ sweep(); notify(); }
    });
  } catch (e) {
    document.getElementById('captcha-wrapper').innerText = '验证组件加载失败，请返回重试';
  }
  setTimeout(sweep, 600);
})();
</script>
</body></html>`
}

const toCaptchaPageUrl = (securityUrl: string) => {
  const index = securityUrl.indexOf('?')
  const query = index >= 0 ? securityUrl.slice(index) : ''
  return `https://y.qq.com/m/client/safety_captcha/index.html${query}`
}

export default forwardRef<QQPhoneLoginModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [logging, setLogging] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [verifyUrl, setVerifyUrl] = useState('')
  const device = useRef<QQDevice | null>(null)
  const qimei = useRef<QQQimei | null>(null)
  const timer = useRef<NodeJS.Timeout | null>(null)
  const sendRef = useRef<() => void>(() => {})
  const captchaRetryRef = useRef(0)

  useEffect(
    () => () => {
      if (timer.current) clearInterval(timer.current)
    },
    []
  )

  useImperativeHandle(
    ref,
    () => ({
      show: () => {
        if (timer.current) {
          clearInterval(timer.current)
          timer.current = null
        }
        setPhone('')
        setCode('')
        setVerifyUrl('')
        setSending(false)
        setLogging(false)
        setCooldown(0)
        modalRef.current?.setVisible(true)
      },
    }),
    []
  )

  const handleClose = useCallback(() => {
    if (timer.current) {
      clearInterval(timer.current)
      timer.current = null
    }
    setVerifyUrl('')
    modalRef.current?.setVisible(false)
  }, [])

  const prepare = useCallback(async () => {
    try {
      device.current ??= createQQDevice()
      if (!qimei.current) {
        try {
          qimei.current = await getQQQimei(device.current)
        } catch (error) {
          log.warn('ACCOUNT qimei_fetch_retry platform=tx attempt=1 reason=unknown', error)
          qimei.current = await getQQQimei(device.current)
        }
      }
      return { device: device.current, qimei: qimei.current }
    } catch (error) {
      log.error('ACCOUNT qimei_fetch_failed platform=tx stage=get_qimei reason=unknown', error)
      throw error
    }
  }, [])

  const sendCode = useCallback(async () => {
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn(
        'ACCOUNT send_captcha_skipped platform=tx stage=validate reason=invalid_param action=input_required'
      )
      return toast('请输入正确手机号')
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const auth = await prepare()
      const result = await sendQQPhoneCode(auth.device, auth.qimei, phone)
      if (result.event === 'captcha') {
        if (captchaRetryRef.current < 2) {
          captchaRetryRef.current += 1
          const delay = 1500 * captchaRetryRef.current
          log.warn(
            `ACCOUNT send_captcha_retry platform=tx attempt=${captchaRetryRef.current} reason=risk_control`
          )
          setTimeout(() => sendRef.current?.(), delay)
          return
        }
        captchaRetryRef.current = 0
        if (result.securityUrl) {
          log.warn(
            'ACCOUNT captcha_page_shown platform=tx reason=risk_control action=captcha_verify_required'
          )
          setVerifyUrl(result.securityUrl)
        } else {
          toast('需要安全验证，但未返回验证页地址', 'long')
        }
        return
      }
      if (result.event === 'frequency') {
        toast('操作过于频繁，请稍后再试', 'long')
        return
      }
      captchaRetryRef.current = 0
      toast('QQ验证码已发送')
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
      log.error('ACCOUNT send_captcha_failed platform=tx reason=unknown', error)
      toast(error instanceof Error ? error.message : 'QQ验证码发送失败', 'long')
    } finally {
      setSending(false)
    }
  }, [phone, cooldown, prepare])
  sendRef.current = sendCode

  const handleVerifyDone = useCallback(() => {
    setVerifyUrl('')
    setTimeout(() => sendRef.current?.(), 500)
  }, [])

  const handleWebViewMessage = useCallback((event: { nativeEvent: { data: string } }) => {
    if (event.nativeEvent.data === 'captchaDone') {
      setVerifyUrl('')
      setTimeout(() => sendRef.current?.(), 500)
    }
  }, [])

  const login = useCallback(async () => {
    if (!phone || !code) {
      log.warn(
        'ACCOUNT login_skipped platform=tx stage=validate reason=invalid_param action=input_required'
      )
      return toast('请输入手机号和验证码')
    }
    setLogging(true)
    try {
      const auth = await prepare()
      const credential = await loginQQPhone(auth.device, auth.qimei, phone, code)
      const cookie = qqCredentialToCookie(credential)
      global.app_event.emit('tx-cookie-set', cookie)
      toast('QQ音乐登录成功')
      handleClose()
    } catch (error) {
      log.error('ACCOUNT login_failed platform=tx reason=unknown', error)
      toast(error instanceof Error ? error.message : 'QQ登录失败', 'long')
    } finally {
      setLogging(false)
    }
  }, [code, phone, prepare, handleClose])

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor="rgba(0,0,0,0.5)">
      <LoginPage title="QQ音乐登录" onClose={handleClose}>
        <LoginScroll>
          <LoginCard title="手机号登录">
            <LoginField
              prefix="+86"
              value={phone}
              onChangeText={setPhone}
              onClearText={() => setPhone('')}
              clearBtn
              placeholder="请输入手机号"
              keyboardType="phone-pad"
              maxLength={11}
              editable={!logging}
            />
            <LoginField
              value={code}
              onChangeText={setCode}
              placeholder="请输入验证码"
              keyboardType="number-pad"
              maxLength={6}
              editable={!logging}
              accessory={
                <LoginCodeButton onPress={sendCode} disabled={cooldown > 0 || sending || logging}>
                  {cooldown > 0 ? `${cooldown}s` : sending ? '发送中' : '获取验证码'}
                </LoginCodeButton>
              }
            />
          </LoginCard>
          <LoginButton label={logging ? '登录中...' : '登录'} disabled={logging} onPress={login} />
          <LoginTip>手机号仅用于接收官方验证码，不会保存在本地。</LoginTip>
        </LoginScroll>
        {verifyUrl ? (
          <LoginVerifyOverlay
            source={{
              html: buildCaptchaHtml(toCaptchaPageUrl(verifyUrl)),
              baseUrl: 'https://y.qq.com',
            }}
            onClose={() => setVerifyUrl('')}
            onMessage={handleWebViewMessage}
            webViewProps={{
              onShouldStartLoadWithRequest: (request) => {
                const url = request.url || ''
                return (
                  url.startsWith('http://') || url.startsWith('https://') || url === 'about:blank'
                )
              },
            }}
            footer={<LoginButton label="完成验证" onPress={handleVerifyDone} />}
            hint="完成上方安全验证后可继续获取验证码"
          />
        ) : null}
      </LoginPage>
    </Modal>
  )
})
