import { useEffect, type RefObject } from 'react'
import type WebView from 'react-native-webview'
import settingState from '@/store/setting/state'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { normalizeFoliaTypographyBackup } from './typography'

const key = 'playDetail.foliaTypography'

export function saveFoliaTypographyFromPage(value: unknown, migrate = false) {
  if (migrate && settingState.setting[key]) return
  const backup = normalizeFoliaTypographyBackup(value)
  if (backup && JSON.stringify(backup) !== JSON.stringify(settingState.setting[key])) {
    updateSetting({ [key]: backup })
  }
}

export function useFoliaTypographyBridge(webView: RefObject<WebView>, ready: boolean) {
  const typography = useSettingValue(key)
  useEffect(() => {
    if (!ready || !typography) return
    webView.current?.injectJavaScript(`window.lxFoliaTypography?.(${JSON.stringify(typography)}); true;`)
  }, [ready, typography, webView])
}
