import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import RNFetchBlob from 'rn-fetch-blob'
import { weapi } from '@/utils/musicSdk/wy/utils/crypto.js'
import { useI18n } from '@/lang'
import Modal, { type ModalType } from '@/components/common/Modal'
import { LoginButton, LoginCard, LoginPage, LoginScroll, LoginTip, LoginVerifyOverlay } from '@/components/login/PhoneLoginUI'
import { VERIFY_DETECT_JS } from './WyPhoneLoginModal'
import Text from '@/components/common/Text'
import { toast } from '@/utils/tools'
import { devLog, log } from '@/utils/log'

export interface WyQrLoginModalType {
  show: () => void
}

const API_BASE = 'https://music.163.com'
const POLL_INTERVAL = 2000
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

const postWeapi = async (path: string, payload: Record<string, unknown>, cookie = '') => {
  let lastError: unknown = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await postWeapiOnce(path, payload, cookie, attempt)
    } catch (error) {
      lastError = error
      const message = error instanceof Error ? error.message : String(error)
      devLog(`ACCOUNT qr_http_retry path=${path} attempt=${attempt} message=${message}`)
      if (attempt < 3) await new Promise((r) => setTimeout(r, 500 * attempt))
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}

const postWeapiOnce = async (path: string, payload: Record<string, unknown>, cookie = '', attempt = 1) => {
  const enc = weapi(payload)
  if (!enc.params || enc.params.length < 20) throw new Error('weapi_empty_params')
  const body = `params=${encodeURIComponent(enc.params)}&encSecKey=${enc.encSecKey}`
  const reqHeaders = {
    'Content-Type': 'application/x-www-form-urlencoded',
    'User-Agent': UA,
    Cookie: 'os=pc; appver=2.10.13',
  }
  devLog(`ACCOUNT qr_http_req path=${path} attempt=${attempt} cookie=${reqHeaders.Cookie} ua=${UA} bodyLen=${body.length} paramsHead=${enc.params.slice(0, 24)} encLen=${enc.encSecKey.length} encHead=${enc.encSecKey.slice(0, 16)}`)
  const resp = await RNFetchBlob.config({ timeout: 15000 }).fetch('POST', `${API_BASE}${path}`, reqHeaders, body)
  const info = resp.info()
  const status = info.status
  const headers = (info.headers || {}) as Record<string, string>
  const setCookieKey = Object.keys(headers).find((k) => k.toLowerCase() === 'set-cookie')
  const setCookie = setCookieKey ? String(headers[setCookieKey] ?? '') : ''
  const text = await resp.text()
  let json: Record<string, any> = {}
  try {
    json = JSON.parse(text)
  } catch {}
  const headerDump = Object.keys(headers).map((k) => `${k}=${String(headers[k]).slice(0, 80)}`).join('|').slice(0, 420)
  devLog(`ACCOUNT qr_http_res path=${path} status=${String(status)} headers=${headerDump} setCookie=${setCookie.slice(0, 160)} bodyLen=${text.length} body=${text.slice(0, 260)}`)
  return { json, setCookie, text }
}

const buildQrPath = (value: string) => {
  const qr = qrcode(0, 'M')
  qr.addData(value)
  qr.make()
  const count = qr.getModuleCount()
  let d = ''
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`
    }
  }
  return { path: d, count }
}

export default forwardRef<WyQrLoginModalType, object>((_, ref) => {
  const t = useI18n()
  const modalRef = useRef<ModalType>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const liveRef = useRef(false)
  const cookieRef = useRef('')
  const [qrUrl, setQrUrl] = useState('')
  const [state, setState] = useState<'loading' | 'waiting' | 'scanned' | 'expired' | 'error'>('loading')
  const [errMsg, setErrMsg] = useState('')
  const [verifyUrl, setVerifyUrl] = useState<string | null>(null)
  const keyRef = useRef('')
  const scannedRef = useRef(false)
  const emptyRetryRef = useRef(0)

  const stopPolling = useCallback(() => {
    liveRef.current = false
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const finish = useCallback((cookie: string) => {
    stopPolling()
    global.app_event.emit('wy-cookie-set', cookie)
    toast(t('login_success_platform', { name: t('platform_netease_music') }))
    modalRef.current?.setVisible(false)
  }, [stopPolling, t])

  const poll = useCallback(async (key: string) => {
    if (!liveRef.current) return
    try {
      const { json, setCookie, text } = await postWeapi('/weapi/login/qrcode/client/login', { key, type: '1' }, cookieRef.current)
      if (!liveRef.current) return
      const code = json?.code
      devLog(`ACCOUNT qr_poll platform=wy code=${String(code)} body=${text.slice(0, 200)} cookie=${setCookie.slice(0, 120)}`)
      const directMusicU = (setCookie.match(/MUSIC_U=([^;,\s]+)/) || [])[1]
      if (directMusicU) {
        const csrf = (setCookie.match(/__csrf=([^;,\s]+)/) || [])[1] || ''
        finish(`MUSIC_U=${directMusicU}; __csrf=${csrf}`)
        return
      }
      if (code == null) {
        emptyRetryRef.current += 1
        if (emptyRetryRef.current > 6) {
          stopPolling()
          setErrMsg(`empty response x${emptyRetryRef.current}`)
          setState('error')
          return
        }
      } else {
        emptyRetryRef.current = 0
      }
      if (code === 800) {
        setState('expired')
        toast(t('qr_expired'))
        return
      }
      if (code === 802) {
        setState('scanned')
        if (!scannedRef.current) {
          scannedRef.current = true
          toast(t('qr_scanned'))
        }
      }
      if (code === -462) {
        const data = json?.data as Record<string, any> | undefined
        const url = data?.url || data?.verifyUrl
        stopPolling()
        devLog(`ACCOUNT qr_need_verify platform=wy url=${String(url || '')} hasUrl=${!!data?.url} verifyType=${String(data?.verifyType ?? '')}`)
        if (url) {
          setVerifyUrl(String(url))
          setState('waiting')
          void Linking.openURL(String(url)).catch((error) => {
            devLog(`ACCOUNT qr_open_browser_failed platform=wy message=${error instanceof Error ? error.message : String(error)}`)
          })
        } else {
          setErrMsg(json?.message || 'need verify')
          setState('error')
        }
        return
      }
      if (code !== 801 && code !== 802 && code !== 803 && code !== 800) {
        stopPolling()
        const msg = [json?.message, json?.msg].filter(Boolean).join(' - ') || `code ${String(code)}`
        devLog(`ACCOUNT qr_block_detail platform=wy code=${String(code)} captchaId=${String(json?.captchaId ?? '')} redirectUrl=${String(json?.redirectUrl ?? '')} message=${msg}`)
        setErrMsg(msg)
        setState('error')
        devLog(`ACCOUNT qr_blocked platform=wy code=${String(code)} message=${msg}`)
        return
      }
      if (code === 803) {
        stopPolling()
        const allCookie = `${setCookie};${String(json?.cookie ?? '')};${text}`
        const musicU = (allCookie.match(/MUSIC_U=([^;,\s"']+)/) || [])[1]
        const csrf = (allCookie.match(/__csrf=([^;,\s"']+)/) || [])[1] || ''
        devLog(`ACCOUNT qr_success platform=wy hasMusicU=${!!musicU} cookie=${allCookie.slice(0, 200)}`)
        if (musicU) {
          finish(`MUSIC_U=${musicU}; __csrf=${csrf}`)
          return
        }
        const message = `803 without MUSIC_U: ${allCookie.slice(0, 120)} reason=cookie_missing_803`
        setErrMsg(message)
        setState('error')
        devLog(`ACCOUNT qr_cookie_missing platform=wy message=${message}`)
        log.error(`ACCOUNT qr_cookie_missing platform=wy message=${message}`)
        return
      }
    } catch (error) {
      devLog(`ACCOUNT qr_poll_failed platform=wy message=${error instanceof Error ? error.message : String(error)}`)
    }
    if (liveRef.current) {
      timerRef.current = setTimeout(() => void poll(key), emptyRetryRef.current > 0 ? 1000 : POLL_INTERVAL)
    }
  }, [finish, stopPolling])

  const loadQr = useCallback(async () => {
    stopPolling()
    liveRef.current = true
    setState('loading')
    setErrMsg('')
    setQrUrl('')
    scannedRef.current = false
    cookieRef.current = ''
    emptyRetryRef.current = 0
    try {
      const keyRes = await postWeapi('/weapi/login/qrcode/unikey', { type: '1' })
      devLog(`ACCOUNT qr_key platform=wy body=${keyRes.text.slice(0, 160)}`)
      cookieRef.current = keyRes.setCookie.split(';').filter((v) => !/^\s*(expires|path|domain|httponly|secure|samesite)=?/i.test(v)).join('; ')
      const key = keyRes.json?.unikey || keyRes.json?.data?.unikey
      keyRef.current = key || ''
      if (!key) throw new Error(keyRes.json?.message || keyRes.json?.msg || `unikey missing: ${keyRes.text.slice(0, 80)}`)
      setQrUrl(`https://music.163.com/login?codekey=${key}`)
      setState('waiting')
      timerRef.current = setTimeout(() => void poll(key), POLL_INTERVAL)
    } catch (error) {
      if (!liveRef.current) return
      const message = error instanceof Error ? error.message : String(error)
      setErrMsg(message)
      setState('error')
      devLog(`ACCOUNT qr_load_failed platform=wy message=${message}`)
      log.error(`ACCOUNT qr_load_failed platform=wy message=${message}`)
    }
  }, [poll, stopPolling])

  useImperativeHandle(ref, () => ({
    show: () => {
      modalRef.current?.setVisible(true)
      void loadQr()
    },
  }), [loadQr])

  useEffect(() => stopPolling, [stopPolling])

  const close = useCallback(() => {
    stopPolling()
    modalRef.current?.setVisible(false)
  }, [stopPolling])

  const handleVerifyMsg = useCallback((event: { nativeEvent: { data: string } }) => {
    try {
      const data = JSON.parse(event.nativeEvent.data)
      if (data.type === 'ok') {
        setVerifyUrl(null)
        devLog('ACCOUNT qr_verify_passed platform=wy')
        toast(t('verify_success_continuing'))
        liveRef.current = true
        setTimeout(() => void poll(keyRef.current), 500)
      }
    } catch {}
  }, [poll, t])

  const handleVerifyCancel = useCallback(() => {
    setVerifyUrl(null)
    devLog('ACCOUNT qr_verify_canceled platform=wy')
  }, [])

  const statusText = state === 'scanned'
    ? t('qr_scanned')
    : state === 'expired'
      ? t('qr_expired')
      : state === 'error'
        ? (errMsg || t('qr_load_failed'))
        : state === 'waiting'
          ? t('qr_waiting')
          : t('qr_loading')

  const qr = qrUrl ? buildQrPath(qrUrl) : null

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor="rgba(0,0,0,0.5)" onHide={stopPolling}>
      <LoginPage title={t('login_title_platform', { name: t('platform_netease_music') })} onClose={close}>
        <LoginScroll>
          <LoginCard title={t('qr_login')}>
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={state !== 'expired' && state !== 'error'}
              onPress={() => void loadQr()}
              style={styles.qrWrap}
            >
              {qr ? (
                <Svg width={190} height={190} viewBox={`0 0 ${qr.count} ${qr.count}`}>
                  <Path d={qr.path} fill="#111" />
                </Svg>
              ) : <View style={styles.qr} />}
              {state === 'expired' || state === 'error' ? (
                <View style={styles.mask}>
                  <Text size={13} color="#fff">{t('qr_refresh')}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
            <Text size={13} style={styles.status}>{statusText}</Text>
          </LoginCard>
          <LoginTip>{t('qr_login_tip')}</LoginTip>
        </LoginScroll>
        {verifyUrl ? (
          <LoginVerifyOverlay
            source={{ html: `<html><body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;font-size:14px;color:#333;padding:24px;text-align:center">${t('verify_in_browser')}</body></html>` }}
            onClose={handleVerifyCancel}
            hint={t('verify_in_browser_hint')}
            footer={
              <LoginButton
                label={t('verify_done_retry')}
                onPress={() => {
                  setVerifyUrl(null)
                  toast(t('verify_success_continuing'))
                  liveRef.current = true
                  setTimeout(() => void poll(keyRef.current), 500)
                }}
              />
            }
          />
        ) : null}
      </LoginPage>
    </Modal>
  )
})

const styles = StyleSheet.create({
  qrWrap: {
    alignSelf: 'center',
    width: 190,
    height: 190,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qr: {
    width: 190,
    height: 190,
  },
  mask: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  status: {
    marginTop: 12,
    textAlign: 'center',
  },
})
