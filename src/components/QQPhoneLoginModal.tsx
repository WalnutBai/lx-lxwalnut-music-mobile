import { forwardRef, useCallback, useImperativeHandle, useRef, useState, useEffect } from 'react'
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import WebView from 'react-native-webview'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { Icon } from '@/components/common/Icon'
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

/**
 * 构建净化的验证页 HTML：
 * - 加载腾讯官方的 music SDK 与 SafetyCaptcha 组件（滑块验证能力保持原样）
 * - ⚠️ 把 Music.client.open 整个替换为空操作 —— 这是页面唯一的「拉起 QQ 音乐客户端 / 操作客户端」通道，
 *   断掉后无论组件内部怎么调，都不可能打开 QQ 音乐客户端
 * - 强制 browser.weixin = false，杜绝「请跳转到QQ音乐打开」分支
 * - 定时扫描并隐藏页面里「打开 QQ 音乐客户端」一类提示文字（不影响滑块 iframe）
 * - 验证完成后 postMessage 通知 RN 自动重发验证码
 */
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

/** securityURL 短链 → 腾讯验证组件实际需要的最终页面 URL（与官方页跳转后的 location.href 一致） */
const toCaptchaPageUrl = (securityUrl: string) => {
  const idx = securityUrl.indexOf('?')
  const query = idx >= 0 ? securityUrl.slice(idx) : ''
  return `https://y.qq.com/m/client/safety_captcha/index.html${query}`
}

export default forwardRef<QQPhoneLoginModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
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
  // 风控自动重试计数：前几次被拦静默重发，仍被拦才展示净化版验证页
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
        // 与酷狗登录弹窗一致：重新打开时把 UI 状态全部复位。
        // 尤其是 cooldown —— 关闭弹窗只清了定时器，若不复位，「获取验证码」会永远停在倒计时不可点。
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
      log.warn('ACCOUNT send_captcha_skipped platform=tx stage=validate reason=invalid_param action=input_required')
      return toast('请输入正确手机号')
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const auth = await prepare()
      const result = await sendQQPhoneCode(auth.device, auth.qimei, phone)
      if (result.event === 'captcha') {
        // 触发腾讯风控时先静默重试发码（多数场景直接通过，不必弹验证页）；
        // 重试仍被拦才展示「净化版」验证页 —— 页面里的客户端拉起通道(JSB)已被禁用，
        // 且「打开QQ音乐客户端」类提示文字会被自动隐藏，用户不会看到任何客户端相关内容。
        if (captchaRetryRef.current < 2) {
          captchaRetryRef.current += 1
          const delay = 1500 * captchaRetryRef.current
          log.warn(`ACCOUNT send_captcha_retry platform=tx attempt=${captchaRetryRef.current} reason=risk_control`)
          setTimeout(() => sendRef.current?.(), delay)
          return
        }
        captchaRetryRef.current = 0
        if (result.securityUrl) {
          log.warn('ACCOUNT captcha_page_shown platform=tx reason=risk_control action=captcha_verify_required')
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

  const handleWebViewMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      if (event.nativeEvent.data === 'captchaDone') {
        setVerifyUrl('')
        setTimeout(() => sendRef.current?.(), 500)
      }
    },
    []
  )

  const login = useCallback(async () => {
    if (!phone || !code) {
      log.warn('ACCOUNT login_skipped platform=tx stage=validate reason=invalid_param action=input_required')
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
          <Text size={18} weight="600">QQ音乐登录</Text>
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
              value={code}
              onChangeText={setCode}
              maxLength={6}
              editable={!logging}
            />
            <TouchableOpacity onPress={sendCode} disabled={cooldown > 0 || sending || logging}>
              <Text size={14} color={cooldown > 0 ? theme['c-font-label'] : '#f0b400'}>
                {cooldown > 0 ? `${cooldown}s` : sending ? '发送中...' : '获取验证码'}
              </Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: logging ? theme['c-border'] : '#ffdc01' }]}
            onPress={login}
            disabled={logging}
          >
            <Text size={16} color="#333" weight="600">{logging ? '登录中...' : '登录'}</Text>
          </TouchableOpacity>
          <Text size={12} color={theme['c-font-label']} style={styles.smsTip}>
            手机号仅用于QQ音乐官方发送验证码与登录接口，不予保存；{'\n'}本地仅存储登录凭证。
          </Text>
        </ScrollView>

        {verifyUrl ? (
          <View style={styles.verifyOverlay}>
            <View style={styles.verifyBox}>
              <View style={styles.verifyHeader}>
                <Text size={16} weight="600">安全验证</Text>
                <TouchableOpacity onPress={() => setVerifyUrl('')} activeOpacity={0.7}>
                  <Icon name="close" size={20} color="#333" />
                </TouchableOpacity>
              </View>
              <WebView
                source={{
                  html: buildCaptchaHtml(toCaptchaPageUrl(verifyUrl)),
                  baseUrl: 'https://y.qq.com',
                }}
                style={{ flex: 1 }}
                javaScriptEnabled
                domStorageEnabled
                cacheEnabled={false}
                incognito
                nestedScrollEnabled
                overScrollMode="never"
                bounces={false}
                setSupportMultipleWindows={false}
                onMessage={handleWebViewMessage}
                onShouldStartLoadWithRequest={(request) => {
                  // 双保险：页面/组件若尝试任何 scheme 跳转（如 qqmusic://）一律拦截
                  const url = request.url || ''
                  return url.startsWith('http://') || url.startsWith('https://') || url === 'about:blank'
                }}
              />
              <TouchableOpacity style={styles.verifyDoneBtn} onPress={handleVerifyDone} activeOpacity={0.8}>
                <Text size={15} color="#333" weight="600">完成验证</Text>
              </TouchableOpacity>
            </View>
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
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  verifyBox: {
    width: '90%',
    height: 420,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  verifyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    height: 44,
  },
  verifyDoneBtn: {
    margin: 12,
    paddingVertical: 12,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffdc01',
  },
})
