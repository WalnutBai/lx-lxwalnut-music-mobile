import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { log } from '@/utils/log'
import { httpFetch } from '@/utils/request'
import { weapi } from '@/utils/musicSdk/wy/utils/crypto'

export interface WyPhoneLoginModalType {
  show: () => void
}
type Mode = 'password' | 'captcha'

export default forwardRef<WyPhoneLoginModalType, object>((_, ref) => {
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const [mode, setMode] = useState<Mode>('password')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [captcha, setCaptcha] = useState('')
  const [busy, setBusy] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const timer = useRef<NodeJS.Timeout | null>(null)

  useImperativeHandle(ref, () => ({ show: () => modalRef.current?.setVisible(true) }), [])
  useEffect(
    () => () => {
      clearInterval(timer.current)
      timer.current = null
    },
    []
  )

  const sendCaptcha = useCallback(async () => {
    log.info('[登录][网易][手机号]开始发送验证码', { phoneLength: phone.length })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][网易][手机号]验证码发送前校验失败', {
        reason: '手机号格式错误',
        phoneLength: phone.length,
      })
      return toast('请输入正确手机号')
    }
    setBusy(true)
    try {
      const { body } = await httpFetch('https://music.163.com/api/sms/captcha/sent', {
        method: 'post',
        headers: { Referer: 'https://music.163.com' },
        form: { ctcode: '86', cellphone: phone },
      }).promise
      log.info('[登录][网易][手机号]验证码接口返回', {
        code: body?.code,
        hasMessage: Boolean(body?.msg),
      })
      if (body.code !== 200) throw new Error(body.msg || '验证码发送失败')
      log.info('[登录][网易][手机号]验证码发送成功')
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
      log.error('[登录][网易][手机号]验证码发送失败', error)
      toast(error instanceof Error ? error.message : '验证码发送失败', 'long')
    } finally {
      setBusy(false)
    }
  }, [phone])

  const login = useCallback(async () => {
    log.info('[登录][网易][手机号]开始登录', { mode, phoneLength: phone.length })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][网易][手机号]登录前校验失败', { reason: '手机号格式错误' })
      return toast('请输入正确手机号')
    }
    if (mode === 'password' && !password) {
      log.warn('[登录][网易][手机号]登录前校验失败', { reason: '密码为空' })
      return toast('请输入密码')
    }
    if (mode === 'captcha' && !captcha) {
      log.warn('[登录][网易][手机号]登录前校验失败', { reason: '验证码为空' })
      return toast('请输入验证码')
    }
    setBusy(true)
    try {
      const payload = {
        phone,
        countrycode: '86',
        remember: true,
        ...(mode === 'captcha' ? { captcha } : { password }),
      }
      const { body } = await httpFetch('https://music.163.com/weapi/login/cellphone', {
        method: 'post',
        headers: { Referer: 'https://music.163.com' },
        form: weapi(payload),
      }).promise
      const cookie = body.cookie || ''
      log.info('[登录][网易][手机号]登录接口返回', {
        code: body?.code,
        hasCookie: Boolean(cookie),
        cookieLength: cookie.length,
        message: body?.msg || body?.message || '',
      })
      if (body.code !== 200 || !cookie) throw new Error(body.msg || '登录失败')
      global.app_event.emit('wy-cookie-set', cookie)
      log.info('[登录][网易][手机号]成功并已发出 Cookie 写入事件', { cookieLength: cookie.length })
      toast('网易云登录成功')
      modalRef.current?.setVisible(false)
    } catch (error) {
      log.error('[登录][网易][手机号]登录失败', error)
      toast(error instanceof Error ? error.message : '登录失败', 'long')
    } finally {
      setBusy(false)
    }
  }, [captcha, mode, password, phone])

  return (
    <Modal ref={modalRef} bgHide={false}>
      <View style={[styles.container, { backgroundColor: theme['c-content-background'] }]}>
        <Text size={18} weight="600">
          网易云手机号登录
        </Text>
        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="手机号"
          placeholderTextColor={theme['c-font-label']}
          style={[styles.input, { color: theme['c-font'] }]}
        />
        <TextInput
          value={mode === 'password' ? password : captcha}
          onChangeText={mode === 'password' ? setPassword : setCaptcha}
          secureTextEntry={mode === 'password'}
          placeholder={mode === 'password' ? '密码' : '验证码'}
          placeholderTextColor={theme['c-font-label']}
          style={[styles.input, { color: theme['c-font'] }]}
        />
        {mode === 'captcha' && (
          <TouchableOpacity disabled={busy || cooldown > 0} onPress={sendCaptcha}>
            <Text color={theme['c-primary']}>{cooldown ? `${cooldown}s后重发` : '发送验证码'}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={() => setMode(mode === 'password' ? 'captcha' : 'password')}>
          <Text color={theme['c-primary']}>
            {mode === 'password' ? '使用验证码登录' : '使用密码登录'}
          </Text>
        </TouchableOpacity>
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
  input: { height: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#999' },
  button: { height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
})
