import { compareVer } from '@/utils'
import { downloadNewVersion, getVersionInfo } from '@/utils/version'
import versionActions from '@/store/version/action'
import versionState, { type InitState } from '@/store/version/state'
import {
  getIgnoreVersion,
  getIgnoreVersionFailTipTime,
  saveIgnoreVersion,
  saveIgnoreVersionFailTipTime,
} from '@/utils/data'
import { showVersionModal } from '@/navigation'
import { Navigation } from 'react-native-navigation'
import { log } from '@/utils/log'
import AsyncStorage from '@react-native-async-storage/async-storage'

const STORAGE_KEY_VERSION = 'debug_custom_version'

export const loadCustomVersion = async () => {
  try {
    const customVersion = await AsyncStorage.getItem(STORAGE_KEY_VERSION)
    if (customVersion && customVersion.trim()) {
      versionActions.setVersionInfo({ version: customVersion.trim() })
    }
  } catch {}
}

export const showModal = async () => {
  if (versionState.showModal) return
  versionActions.setVisibleModal(true)
  const success = await showVersionModal()
  if (!success) {
    versionActions.setVisibleModal(false)
  }
}

export const hideModal = (componentId: string) => {
  if (!versionState.showModal) return
  versionActions.setVisibleModal(false)
  void Navigation.dismissOverlay(componentId)
}

export const checkUpdate = async (silent = false) => {
  versionActions.setVersionInfo({ status: 'checking' })
  let versionInfo: InitState['versionInfo'] = { ...versionState.versionInfo, isLatest: false }
  try {
    const { version, desc, history } = await getVersionInfo()
    versionInfo.newVersion = {
      version,
      desc,
      history,
    }
  } catch (err) {
    log.error('[Version] 获取版本信息失败:', (err as any)?.message)
    versionInfo.newVersion = {
      version: '0.0.0',
      desc: '',
      history: [],
    }
  }

  if (versionInfo.newVersion.version == '0.0.0') {
    versionInfo.isUnknown = true
    versionInfo.status = 'error'
  } else {
    versionInfo.status = 'idle'
    versionInfo.isUnknown = false
    versionInfo.isLatest = compareVer(versionInfo.version, versionInfo.newVersion.version) != -1
  }

  const ignoredVersion = await getIgnoreVersion()
  versionActions.setIgnoreVersion(ignoredVersion)
  versionActions.setVersionInfo(versionInfo)

  if (!versionInfo.isLatest && !silent) {
    if (versionInfo.isUnknown) {
      const time = await getIgnoreVersionFailTipTime()
      if (Date.now() - time < 7 * 86400000) return
      saveIgnoreVersionFailTipTime(Date.now())
      showModal()
    } else if (versionInfo.newVersion.version != ignoredVersion) {
      showModal()
    }
  }
}

export const downloadUpdate = () => {
  versionActions.setVersionInfo({ status: 'downloading' })
  versionActions.setProgress({ total: 0, current: 0 })
  const version = versionState.versionInfo.newVersion!.version
  log.info(`[Update] Starting download for version ${version}`)

  downloadNewVersion(version, (total: number, current: number) => {
    versionActions.setProgress({ total, current })
  })
    .then(() => {
      versionActions.setVersionInfo({ status: 'downloaded' })
      log.info(`[Update] Download completed for version ${version}`)
    })
    .catch((err: any) => {
      versionActions.setVersionInfo({ status: 'error' })
      log.error(
        `[Update] Download failed for version ${version}:`,
        err?.message || err || 'Unknown error'
      )
    })
}

export const setIgnoreVersion = (version: InitState['ignoreVersion']) => {
  versionActions.setIgnoreVersion(version)
  saveIgnoreVersion(version)
}
