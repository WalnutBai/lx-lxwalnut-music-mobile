import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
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
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const device = useRef<QQDevice | null>(null)
  const qimei = useRef<QQQimei | null>(null)
  const timer = useRef<NodeJS.Timeout | null>(null)
  useImperativeHandle(
    ref,
    () => ({
      show: () => {
        log.info('[登录][QQ][手机号]打开登录弹窗')
        modalRef.current?.setVisible(true)
      },
    }),
    []
  )
  const prepare = useCallback(async () => {
    try {
      device.current ??= createQQDevice()
      log.info('[登录][QQ][手机号]设备参数准备完成', {
        model: device.current.model,
        sdk: device.current.sdk,
      })
      qimei.current ??= await getQQQimei(device.current)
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
    log.info('[登录][QQ][手机号]开始发送验证码', { phoneLength: phone.length })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][QQ][手机号]验证码发送前校验失败', { reason: '手机号格式错误' })
      return toast('请输入正确手机号')
    }
    setBusy(true)
    try {
      const auth = await prepare()
      await sendQQPhoneCode(auth.device, auth.qimei, phone)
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
      setBusy(false)
    }
  }, [phone, prepare])
  const login = useCallback(async () => {
    log.info('[登录][QQ][手机号]开始登录', { phoneLength: phone.length, codeLength: code.length })
    if (!phone || !code) {
      log.warn('[登录][QQ][手机号]登录前校验失败', { reason: '手机号或验证码为空' })
      return toast('请输入手机号和验证码')
    }
    setBusy(true)
    try {
      const auth = await prepare()
      const credential = await loginQQPhone(auth.device, auth.qimei, phone, code)
      log.info('[登录][QQ][手机号]Credential获取成功', {
        musicid: credential.musicid,
        hasMusickey: Boolean(credential.musickey),
        loginType: credential.loginType,
      })
      const cookie = qqCredentialToCookie(credential)
      global.app_event.emit('tx-cookie-set', cookie)
      log.info('[登录][QQ][手机号]Cookie写入事件已发出', { cookieLength: cookie.length })
      toast('QQ音乐登录成功')
      modalRef.current?.setVisible(false)
    } catch (error) {
      log.error('[登录][QQ][手机号]登录失败', error)
      toast(error instanceof Error ? error.message : 'QQ登录失败', 'long')
    } finally {
      setBusy(false)
    }
  }, [code, phone, prepare])
  return (
    <Modal ref={modalRef} bgHide={false}>
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <Text size={18} weight="600">
          QQ音乐手机号登录
        </Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="手机号"
          placeholderTextColor={theme['c-font-label']}
          style={[styles.input, { color: theme['c-font'] }]}
        />
        <View style={styles.codeRow}>
          <TextInput
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            placeholder="验证码"
            placeholderTextColor={theme['c-font-label']}
            style={[styles.input, styles.codeInput, { color: theme['c-font'] }]}
          />
          <TouchableOpacity disabled={busy || cooldown > 0} onPress={sendCode}>
            <Text color={theme['c-primary']}>{cooldown ? `${cooldown}s` : '获取验证码'}</Text>
          </TouchableOpacity>
        </View>
        <TouchableOpacity
          disabled={busy}
          onPress={login}
          style={[styles.button, { backgroundColor: theme['c-primary'] }]}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text color="#fff">登录</Text>}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => modalRef.current?.setVisible(false)}>
          <Text color={theme['c-font-label']}>取消</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  )
})
const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 24,
    right: 24,
    top: '25%',
    padding: 20,
    borderRadius: 12,
    gap: 12,
  },
  input: {
    height: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#999',
    flex: 1,
  },
  codeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  codeInput: { minWidth: 0 },
  button: { height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
})
