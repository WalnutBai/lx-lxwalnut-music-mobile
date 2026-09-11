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
        log.info('[登录][QQ][手机号]打开登录界面')
        setPhone('')
        setCode('')
        setVerifyUrl('')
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
      log.info('[登录][QQ][手机号]设备参数准备完成', {
        model: device.current.model,
        sdk: device.current.sdk,
      })
      if (!qimei.current) {
        try {
          qimei.current = await getQQQimei(device.current)
        } catch (error) {
          log.warn('[登录][QQ][手机号]QIMEI 获取失败，重试一次', error)
          qimei.current = await getQQQimei(device.current)
        }
      }
      log.info('[登录][QQ][手机号]QIMEI 准备完成', {
        hasQ16: Boolean(qimei.current.q16),
        hasQ36: Boolean(qimei.current.q36),
      })
      return { device: device.current, qimei: qimei.current }
    } catch (error) {
      log.error('[登录][QQ][手机号]设备/QIMEI准备失败', error)
      throw error
    }
  }, [])

  const sendCode = useCallback(async () => {
    log.info('[登录][QQ][手机号]开始发送验证码', { phone })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][QQ][手机号]验证码发送前校验失败', { reason: '手机号格式错误' })
      return toast('请输入正确手机号')
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const auth = await prepare()
      const result = await sendQQPhoneCode(auth.device, auth.qimei, phone)
      if (result.event === 'captcha') {
        log.info('[登录][QQ][手机号]需要安全验证，内嵌 WebView 打开验证页', { securityUrl: result.securityUrl })
        if (result.securityUrl) setVerifyUrl(result.securityUrl)
        else toast('需要安全验证，但未返回验证页地址', 'long')
        return
      }
      if (result.event === 'frequency') {
        log.warn('[登录][QQ][手机号]操作过于频繁')
        toast('操作过于频繁，请稍后再试', 'long')
        return
      }
      log.info('[登录][QQ][手机号]验证码发送成功')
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
      log.error('[登录][QQ][手机号]验证码发送失败', error)
      toast(error instanceof Error ? error.message : 'QQ验证码发送失败', 'long')
    } finally {
      setSending(false)
    }
  }, [phone, cooldown, prepare])
  sendRef.current = sendCode

  const handleVerifyDone = useCallback(() => {
    log.info('[登录][QQ][手机号]滑块验证完成，关闭验证页并重新发送验证码')
    setVerifyUrl('')
    setTimeout(() => sendRef.current?.(), 500)
  }, [])

  const login = useCallback(async () => {
    log.info('[登录][QQ][手机号]开始登录', { phone, codeLength: code.length })
    if (!phone || !code) {
      log.warn('[登录][QQ][手机号]登录前校验失败', { reason: '手机号或验证码为空' })
      return toast('请输入手机号和验证码')
    }
    setLogging(true)
    try {
      const auth = await prepare()
      const credential = await loginQQPhone(auth.device, auth.qimei, phone, code)
      log.info('[登录][QQ][手机号]Credential获取成功', {
        musicid: credential.musicid,
        hasMusickey: Boolean(credential.musickey),
        loginType: credential.loginType,
        hasEncryptUin: Boolean(credential.encryptUin),
        encryptUin: credential.encryptUin,
        encryptUinLen: String(credential.encryptUin ?? '').length,
      })
      const cookie = qqCredentialToCookie(credential)
      log.info('[登录][QQ][手机号]生成的完整 Cookie', {
        cookie,
        cookieLength: cookie.length,
      })
      global.app_event.emit('tx-cookie-set', cookie)
      log.info('[登录][QQ][手机号]Cookie写入事件已发出', { cookieLength: cookie.length })
      toast('QQ音乐登录成功')
      handleClose()
    } catch (error) {
      log.error('[登录][QQ][手机号]登录失败', error)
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
              <Text size={14} color={cooldown > 0 ? theme['c-font-label'] : '#1677ff'}>
                {cooldown > 0 ? `${cooldown}s` : sending ? '发送中...' : '获取验证码'}
              </Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={[styles.loginBtn, { backgroundColor: logging ? theme['c-border'] : '#1677ff' }]}
            onPress={login}
            disabled={logging}
          >
            <Text size={16} color="#fff" weight="600">{logging ? '登录中...' : '登录'}</Text>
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
                source={{ uri: verifyUrl }}
                style={{ flex: 1 }}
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
                onShouldStartLoadWithRequest={(request) => {
                  // 验证页完成滑块后可能触发 scheme 跳转（如 qqmusic://）拉起 QQ 音乐 App，
                  // 这里只放行 http/https，拦截一切 scheme 跳转。
                  const url = request.url || ''
                  if (url.startsWith('http://') || url.startsWith('https://')) return true
                  log.info('[登录][QQ][手机号]拦截验证页 scheme 跳转', { url })
                  return false
                }}
              />
              <TouchableOpacity style={styles.verifyDoneBtn} onPress={handleVerifyDone} activeOpacity={0.8}>
                <Text size={15} color="#fff" weight="600">验证完成</Text>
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
    backgroundColor: '#1677ff',
  },
})
