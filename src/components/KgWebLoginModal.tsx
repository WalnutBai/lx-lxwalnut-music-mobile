import { localizeZhTw } from '@/lang/zhTw'
import { forwardRef, useImperativeHandle, useRef, useCallback, useState, useEffect } from 'react'
import { View, StyleSheet, TouchableOpacity, TextInput, Modal as RNModal } from 'react-native'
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
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { toast } from '@/utils/tools'
import {
  sendCaptcha,
  loginByPhone,
  buildCookieString,
  getVerifyInfo,
  verifyUserInfo,
} from '@/utils/musicSdk/kg/utils/api'

export interface KgWebLoginModalType {
  show: () => void
}

function generateVerifyHtml(txappid: string, ssaCode: string): string {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>*{margin:0;padding:0}body{background:transparent}</style></head><body><script>
var appid='${txappid}';var code='${ssaCode}';
var s=document.createElement('script');s.src='https://turing.captcha.qcloud.com/TCaptcha.js';
s.onload=function(){var c=new TencentCaptcha(appid,function(r){
if(r.ret===0){window.ReactNativeWebView.postMessage(JSON.stringify({type:'ok',ticket:r.ticket,randstr:r.randstr,appid:appid,code:code}));}
else{window.ReactNativeWebView.postMessage(JSON.stringify({type:'captcha_fail',ret:r.ret,desc:r.desc}));}
},{type:'popup',enableDarkMode:false,themeColor:'#1677ff'});c.show();};
s.onerror=function(e){window.ReactNativeWebView.postMessage(JSON.stringify({type:'error',msg:String(e)}));};
document.head.appendChild(s);</script></body></html>`
}

const KgWebLoginModal = forwardRef<KgWebLoginModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [cooldown, setCooldown] = useState(0)
  const [logging, setLogging] = useState(false)
  const [showVerify, setShowVerify] = useState(false)
  const [verifyHtml, setVerifyHtml] = useState('')
  const [showMultiAccount, setShowMultiAccount] = useState(false)
  const [pendingData, setPendingData] = useState<{ mobile: string; code: string } | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const cdRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const sendRef = useRef<() => void>(() => {})

  useEffect(
    () => () => {
      if (timerRef.current) clearInterval(timerRef.current)
      if (cdRef.current) clearInterval(cdRef.current)
    },
    []
  )

  const handleClose = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (cdRef.current) {
      clearInterval(cdRef.current)
      cdRef.current = null
    }
    setShowVerify(false)
    setShowMultiAccount(false)
    setPendingData(null)
    setSelectedId('')
    modalRef.current?.setVisible(false)
  }, [])

  useImperativeHandle(ref, () => ({
    show() {
      setPhone('')
      setCode('')
      setSending(false)
      setCountdown(0)
      setCooldown(0)
      setLogging(false)
      setShowVerify(false)
      setShowMultiAccount(false)
      setPendingData(null)
      setSelectedId('')
      modalRef.current?.setVisible(true)
    },
  }))

  const handleVerifyMsg = useCallback(async (e: any) => {
    try {
      const d = JSON.parse(e.nativeEvent.data)
      console.log('[KG_LOGIN] slider_captcha_callback:', JSON.stringify(d))
      console.log('[KG_LOGIN] slider_raw_callback:', JSON.stringify(d))
      if (d.type === 'ok') {
        const vcode =
          'KGCodeTX|' + JSON.stringify({ ticket: d.ticket, randstr: d.randstr, txappid: d.appid })
        console.log('[KG_LOGIN] submit_captcha_result...')
        const r = await verifyUserInfo(d.code, 23, vcode, '', '')
        console.log('[KgLogin] verifyUserInfo result:', JSON.stringify(r))
        setShowVerify(false)
        if (r.success) {
          toast('验证通过')
          setTimeout(() => sendRef.current?.(), 500)
        } else toast('验证失败')
      } else if (d.type === 'error') {
        console.log('[KG_LOGIN] script_load_failed:', d.msg)
        toast('验证脚本加载失败，请检查网络')
        setShowVerify(false)
      } else if (d.type === 'captcha_fail') {
        console.log('[KG_LOGIN] captcha_failed, ret=', d.ret, 'desc=', d.desc)
        toast('验证失败: ' + (d.desc || '请重试'))
        setShowVerify(false)
      } else {
        console.log('[KG_LOGIN] unknown_callback_type:', d.type)
        setShowVerify(false)
      }
    } catch (err) {
      console.error('[KgLogin] handleVerifyMsg error:', err instanceof Error ? err.message : err)
      setShowVerify(false)
    }
  }, [])

  const handleSendCode = useCallback(async () => {
    if (!phone || phone.length < 11) {
      toast('请输入正确的手机号')
      return
    }
    if (cooldown > 0) {
      toast('请稍后再试')
      return
    }
    setSending(true)
    try {
      console.log(
        '[KgLogin] sendCaptcha mobile:',
        phone.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2'),
        'len:',
        phone.length
      )
      const result = await sendCaptcha(phone, () => {})
      console.log('[KgLogin] sendCaptcha result:', JSON.stringify(result))
      if (result.success) {
        console.log('[KG_LOGIN] captcha_sent')
        toast('验证码已发送')
        let s = 60
        setCountdown(s)
        timerRef.current = setInterval(() => {
          s--
          setCountdown(s)
          if (s <= 0 && timerRef.current) {
            clearInterval(timerRef.current)
            timerRef.current = null
          }
        }, 1000)
      } else if (result.ssaCode) {
        console.log('[KG_LOGIN] slider_captcha_required, ssaCode:', result.ssaCode)
        const vr = await getVerifyInfo(result.ssaCode)
        if (vr.success && vr.data?.txappid) {
          setVerifyHtml(generateVerifyHtml(vr.data.txappid, result.ssaCode))
          setShowVerify(true)
        } else {
          console.log('[KgLogin] getVerifyInfo failed:', vr.message)
          toast('获取验证信息失败')
        }
      } else {
        console.log('[KgLogin] sendCaptcha failed:', result.message)
        toast(result.message || '发送验证码失败')
      }
    } catch (err: any) {
      console.error('[KgLogin] sendCaptcha error:', err instanceof Error ? err.message : err)
      toast('发送验证码失败: ' + (err.message || ''))
    } finally {
      setSending(false)
      setCooldown(2)
      cdRef.current = setInterval(() => {
        setCooldown((p) => {
          if (p <= 1) {
            if (cdRef.current) {
              clearInterval(cdRef.current)
              cdRef.current = null
            }
            return 0
          }
          return p - 1
        })
      }, 1000)
    }
  }, [phone, cooldown, sending])
  sendRef.current = handleSendCode

  const handleMultiLogin = useCallback(
    async (userId: string) => {
      if (!pendingData) return
      setShowMultiAccount(false)
      setLogging(true)
      try {
        const r = await loginByPhone(pendingData.mobile, pendingData.code, () => {}, userId)
        if (r.success && r.data) {
          global.app_event.emit('kg-cookie-set', buildCookieString(r.data), 'login')
          toast('登录成功！')
          handleClose()
        } else toast(r.message || '登录失败')
      } catch {
        toast('登录失败')
      } finally {
        setLogging(false)
        setPendingData(null)
      }
    },
    [pendingData, handleClose]
  )

  const handleLogin = useCallback(async () => {
    if (!phone || phone.length < 11) {
      toast('请输入正确的手机号')
      return
    }
    if (!code || code.length < 4) {
      toast('请输入验证码')
      return
    }
    setLogging(true)
    try {
      const r = await loginByPhone(phone, code, () => {})
      console.log('[KgLogin] loginByPhone result:', JSON.stringify(r))
      if (r.success && r.data) {
        global.app_event.emit('kg-cookie-set', buildCookieString(r.data), 'login')
        toast('登录成功！')
        handleClose()
      } else if (r.message?.includes('34175')) {
        setPendingData({ mobile: phone, code })
        setShowMultiAccount(true)
      } else toast(r.message || '登录失败')
    } catch {
      toast('登录失败')
    } finally {
      setLogging(false)
    }
  }, [phone, code, handleClose])

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor="rgba(0,0,0,0.5)">
      <LoginPage title="酷狗音乐登录" onClose={handleClose}>
        <LoginScroll>
          <LoginCard title="手机号登录">
            <LoginField
              prefix="+86"
              value={phone}
              onChangeText={setPhone}
              onClearText={() => setPhone('')}
              clearBtn
              placeholder={localizeZhTw('请输入手机号')}
              keyboardType="phone-pad"
              maxLength={11}
              editable={!logging}
            />
            <LoginField
              value={code}
              onChangeText={setCode}
              placeholder={localizeZhTw('请输入验证码')}
              keyboardType="number-pad"
              maxLength={6}
              editable={!logging}
              accessory={
                <LoginCodeButton
                  onPress={handleSendCode}
                  disabled={countdown > 0 || sending || cooldown > 0 || logging}
                >
                  {countdown > 0
                    ? `${countdown}s`
                    : sending
                      ? '发送中'
                      : cooldown > 0
                        ? '请稍候'
                        : '获取验证码'}
                </LoginCodeButton>
              }
            />
          </LoginCard>
          <LoginButton
            label={logging ? '登录中...' : '登录'}
            disabled={logging}
            onPress={handleLogin}
          />
          <LoginTip>手机号仅用于接收官方验证码，不会保存在本地。</LoginTip>
        </LoginScroll>

        {showVerify && verifyHtml ? (
          <LoginVerifyOverlay
            source={{ html: verifyHtml }}
            onClose={() => setShowVerify(false)}
            onMessage={handleVerifyMsg}
            webViewProps={{
              allowsFullscreenVideo: true,
              mediaPlaybackRequiresUserAction: false,
            }}
            hint="完成滑块验证后会自动继续获取验证码"
          />
        ) : null}

        <RNModal
          visible={showMultiAccount}
          transparent
          animationType="fade"
          onRequestClose={() => setShowMultiAccount(false)}
        >
          <View style={styles.dialogOverlay}>
            <View
              style={[
                styles.dialogBox,
                {
                  backgroundColor: theme['c-card'] || theme['c-surface'],
                  borderColor: theme['c-surface-border'],
                },
              ]}
            >
              <Text size={16} style={styles.dialogTitle}>
                该手机号绑定了多个账号
              </Text>
              <Text size={12} color={theme['c-font-label']} style={styles.dialogDesc}>
                请输入需要登录的酷狗ID
              </Text>
              <View
                style={[
                  styles.dialogField,
                  {
                    backgroundColor: theme['c-primary-alpha-800'],
                    borderColor: theme['c-surface-border'],
                  },
                ]}
              >
                <TextInput
                  style={[styles.dialogInput, { color: theme['c-font'] }]}
                  placeholder={localizeZhTw('酷狗ID')}
                  placeholderTextColor={theme['c-font-label']}
                  selectionColor={theme['c-primary']}
                  value={selectedId}
                  onChangeText={setSelectedId}
                  keyboardType="number-pad"
                  autoFocus
                />
              </View>
              <LoginButton
                label="确定登录"
                disabled={!selectedId.trim()}
                onPress={() => handleMultiLogin(selectedId)}
              />
              <TouchableOpacity
                style={styles.dialogCancel}
                activeOpacity={0.7}
                onPress={() => {
                  setShowMultiAccount(false)
                  setPendingData(null)
                  setSelectedId('')
                }}
              >
                <Text size={14} color={theme['c-font-label']}>
                  取消
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </RNModal>
      </LoginPage>
    </Modal>
  )
})

export default KgWebLoginModal

const styles = StyleSheet.create({
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  dialogBox: {
    width: '80%',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 16,
  },
  dialogTitle: { textAlign: 'center', fontWeight: '600' },
  dialogDesc: { textAlign: 'center', marginTop: 6 },
  dialogField: {
    marginTop: 16,
    height: 40,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  dialogInput: { fontSize: 15, padding: 0 },
  dialogCancel: { marginTop: 12, alignItems: 'center', paddingVertical: 6 },
})
