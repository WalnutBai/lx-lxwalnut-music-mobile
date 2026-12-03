import { useEffect } from 'react'
import { NativeModules, PermissionsAndroid } from 'react-native'
import { getPlayerSessionId } from '@/utils/audioFx'
import type WebView from 'react-native-webview'

export default function useFoliaSpectrum(
  enabled: boolean,
  trackId: string | null,
  web: React.RefObject<WebView>
) {
  useEffect(() => {
    const spectrum = NativeModules.AudioFxModule
    if (!enabled || !spectrum?.startFoliaSpectrum) return
    let active = true
    let handle = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      const bands = await spectrum.readFoliaSpectrum(handle)
      if (!active) return
      if (bands) web.current?.injectJavaScript(`window.__foliaWallpaperPushAudio?.(${JSON.stringify(bands)}); true;`)
      timer = setTimeout(() => { void tick().catch(() => {}) }, 100)
    }
    const start = async () => {
      if (!await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO) || !active) return
      const sessionId = await getPlayerSessionId()
      if (!active || !sessionId) return
      handle = await spectrum.startFoliaSpectrum(sessionId)
      if (!handle) return
      if (active) await tick()
      else spectrum.stopFoliaSpectrum(handle)
    }
    void start().catch(() => {})
    return () => {
      active = false
      clearTimeout(timer)
      if (handle) spectrum.stopFoliaSpectrum(handle)
      web.current?.injectJavaScript('window.__foliaWallpaperPushAudio?.(null); true;')
    }
  }, [enabled, trackId, web])
}
