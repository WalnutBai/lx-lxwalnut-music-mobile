import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import CookieManager from '@react-native-cookies/cookies'
import WebView from 'react-native-webview'
import {
  completeWyRenewal,
  setWyRenewalListener,
  takePendingWyRenewal,
  type WyRenewalRequest,
} from '@/utils/wyRenewal'

const PAGE_URL = 'https://music.163.com/'
const WEAPI_URL = 'https://music.163.com/weapi/login/token/refresh'
const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Safari/537.36'
const POLL_INTERVAL = 2000
const POLL_MAX = 10

const randHex = (len: number) =>
  Array.from({ length: len }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('')

const ENV_COOKIE_FIELDS: Array<[string, string]> = [
  ['__remember_me', 'true'],
  ['ntes_kaola_ad', '1'],
  ['_ntes_nuid', randHex(32)],
  ['_ntes_nnid', `${randHex(32)},${Date.now()}`],
  ['deviceId', randHex(32)],
  ['WNMCID', `${randHex(6)}.${Date.now()}.01.0`],
  ['WEVNSM', '1.0.0'],
  ['NMTID', `00O${randHex(38)}`],
  ['os', 'pc'],
  ['appver', '3.1.17.204416'],
  ['osver', 'Microsoft-Windows-10-Professional-build-19045-64bit'],
  ['channel', 'netease'],
]

export default () => {
  const [request, setRequest] = useState<WyRenewalRequest | null>(null)
  const [readyToPost, setReadyToPost] = useState(false)
  const pollStartedRef = useRef('')

  useEffect(() => {
    setWyRenewalListener((req) => setRequest(req))
    const pending = takePendingWyRenewal()
    if (pending) setRequest(pending)
    return () => setWyRenewalListener(null)
  }, [])

  useEffect(() => {
    if (!request) {
      setReadyToPost(false)
      return
    }
    setReadyToPost(false)
    const fields = [
      ...request.cookie
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean),
      ...ENV_COOKIE_FIELDS.map(([n, v]) => `${n}=${v}`),
    ]
    let cancelled = false
    void Promise.all(
      fields.map(async (pair) => {
        const index = pair.indexOf('=')
        if (index <= 0) return
        await CookieManager.set(
          PAGE_URL,
          { name: pair.slice(0, index), value: pair.slice(index + 1), path: '/' },
          true
        )
      })
    ).then(
      () => {
        if (cancelled) return
        setReadyToPost(true)
      },
      (err) => {
        if (cancelled) return
        completeWyRenewal(request.id, {
          code: -1,
          musicU: '',
          csrf: '',
          rawBody: `cookie write failed: ${err instanceof Error ? err.message : String(err)}`,
        })
        setRequest(null)
      }
    )
    return () => {
      cancelled = true
    }
  }, [request])

  const startPolling = (req: WyRenewalRequest) => {
    if (pollStartedRef.current === String(req.id)) return
    pollStartedRef.current = String(req.id)
    const oldMusicU = (req.cookie.match(/MUSIC_U=([^;]+)/) || [])[1] || ''
    let attempts = 0
    const pollTimer = setInterval(() => {
      attempts += 1
      void CookieManager.get(PAGE_URL, true).then(
        (cookies) => {
          const musicU = cookies?.MUSIC_U?.value || ''
          const csrf = cookies?.__csrf?.value || ''
          const rotated = Boolean(musicU) && musicU !== oldMusicU
          if (rotated) {
            clearInterval(pollTimer)
            completeWyRenewal(req.id, {
              code: 200,
              musicU,
              csrf,
              rawBody: 'rotated (post navigation)',
            })
            setRequest(null)
          } else if (attempts >= POLL_MAX) {
            clearInterval(pollTimer)
            completeWyRenewal(req.id, {
              code: -1,
              musicU: '',
              csrf: '',
              rawBody: 'cookie poll timeout: MUSIC_U not rotated (post navigation)',
            })
            setRequest(null)
          }
        },
        (error) => {
          clearInterval(pollTimer)
          completeWyRenewal(req.id, {
            code: -1,
            musicU: '',
            csrf: '',
            rawBody: `cookie read failed: ${error instanceof Error ? error.message : String(error ?? 'unknown error')}`,
          })
          setRequest(null)
        }
      )
    }, POLL_INTERVAL)
  }

  const handleLoadEnd = (url: string) => {
    if (request && url.startsWith(WEAPI_URL)) startPolling(request)
  }

  if (!request || !readyToPost) return null

  return (
    <View style={styles.host} pointerEvents="none">
      <WebView
        source={{
          uri: WEAPI_URL,
          method: 'POST',
          body: request.body,
        }}
        style={styles.webview}
        userAgent={DESKTOP_UA}
        javaScriptEnabled
        domStorageEnabled
        sharedCookiesEnabled
        setSupportMultipleWindows={false}
        onLoadEnd={(e) => handleLoadEnd(e.nativeEvent.url || '')}
        onShouldStartLoadWithRequest={(e) => {
          const url = e.url || ''
          let host = ''
          try {
            host = new URL(url).hostname || ''
          } catch {
            return false
          }
          return /(^|\.)music\.163\.com$/.test(host)
        }}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
  },
  webview: { width: 1, height: 1 },
})
