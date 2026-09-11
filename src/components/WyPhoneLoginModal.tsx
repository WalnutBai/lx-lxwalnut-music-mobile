import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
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
  const timer = useRef<NodeJS.Timeout | null>(null)

  useImperativeHandle(
    ref,
    () => ({
      show: () => {
        log.info('[登录][网易][手机号]打开登录界面')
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
    modalRef.current?.setVisible(false)
  }, [])

  const sendCaptcha = useCallback(async () => {
    log.info('[登录][网易][手机号]开始发送验证码', { phone })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][网易][手机号]验证码发送前校验失败', { reason: '手机号格式错误' })
      return toast('请输入正确手机号')
    }
    if (cooldown > 0) return
    setSending(true)
    try {
      const formData = { ctcode: '86', secrete: 'music_middleuser_pclogin', cellphone: phone }
      log.info('[登录][网易][手机号]验证码请求体', { url: SEND_CAPTCHA_URL, form: JSON.stringify(formData) })
      const { body } = await httpFetch(SEND_CAPTCHA_URL, {
        method: 'post',
        headers: { Referer: 'https://music.163.com' },
        form: formData,
      }).promise
      log.info('[登录][网易][手机号]验证码接口返回', { response: JSON.stringify(body) })
      if (body?.code !== 200) throw new Error(body?.msg || body?.message || '验证码发送失败')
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
      setSending(false)
    }
  }, [phone, cooldown])

  const login = useCallback(async () => {
    log.info('[登录][网易][手机号]开始登录', { phone })
    if (!/^\d{5,20}$/.test(phone)) {
      log.warn('[登录][网易][手机号]登录前校验失败', { reason: '手机号格式错误' })
      return toast('请输入正确手机号')
    }
    if (!captcha) {
      log.warn('[登录][网易][手机号]登录前校验失败', { reason: '验证码为空' })
      return toast('请输入验证码')
    }
    setLogging(true)
    try {
      const formBody = `type=1&https=true&phone=${encodeURIComponent(phone)}&countrycode=86&captcha=${encodeURIComponent(captcha)}&remember=true`
      log.info('[登录][网易][手机号]登录请求体', { url: LOGIN_URL, formBody })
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
      log.info('[登录][网易][手机号]登录接口返回', {
        code: body?.code,
        hasToken: Boolean(body?.token),
        hasMusicU: cookie.includes('MUSIC_U='),
        setCookie,
        response: JSON.stringify(body),
      })
      if (body?.code !== 200 || !cookie) {
        throw new Error((body?.msg as string) || (body?.message as string) || '登录失败，未获取到 Cookie')
      }
      // 校验 cookie 有效性（复用网页登录的 getUid 校验，防止拿到无效凭证）
      let uid: unknown
      try {
        uid = await wyApi.getUid(cookie)
      } catch (error) {
        log.error('[登录][网易][手机号]Cookie 校验失败', error)
        throw new Error(`登录凭证校验失败：${error instanceof Error ? error.message : String(error)}`)
      }
      log.info('[登录][网易][手机号]Cookie 校验通过', { uid: String(uid) })
      global.app_event.emit('wy-cookie-set', cookie)
      log.info('[登录][网易][手机号]成功并已发出 Cookie 写入事件', { cookieLength: cookie.length })
      toast('网易云登录成功')
      handleClose()
    } catch (error) {
      log.error('[登录][网易][手机号]登录失败', error)
      toast(error instanceof Error ? error.message : '登录失败', 'long')
    } finally {
      setLogging(false)
    }
  }, [captcha, phone, handleClose])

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
            手机号仅用于网易云音乐官方发送验证码与登录接口，不予保存；{'\n'}本地仅存储登录凭证。
          </Text>
        </ScrollView>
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
})
