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
      console.log('[Version] 使用自定义版本号:', customVersion.trim())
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
  console.log('[Version] ========== 开始检查更新 ==========')
  console.log('[Version] 当前版本:', versionState.versionInfo.version)
  versionActions.setVersionInfo({ status: 'checking' })
  let versionInfo: InitState['versionInfo'] = { ...versionState.versionInfo }
  try {
    const { version, desc, history } = await getVersionInfo()
    console.log('[Version] 获取到版本信息:')
    console.log('  - 最新版本:', version)
    console.log('  - 更新说明:', desc?.substring(0, 100) + '...')
    console.log('  - 历史版本数:', history?.length || 0)
    console.log('[Version] 完整 JSON:', JSON.stringify({ version, desc, history }, null, 2))
    versionInfo.newVersion = {
      version,
      desc,
      history,
    }
  } catch (err) {
    console.log('[Version] 获取版本信息失败:', (err as any)?.message)
    versionInfo.newVersion = {
      version: '0.0.0',
      desc: '',
      history: [],
    }
  }
  // const versionInfo = {
  //   version: '1.9.0',
  //   desc: '- 更新xxx\n- 修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达修复xxx123的萨达',
  //   history: [{ version: '1.8.0', desc: '- 更新xxx22\n- 修复xxx22' }, { version: '1.7.0', desc: '- 更新xxx22\n- 修复xxx22' }],
  // }
  if (versionInfo.newVersion.version == '0.0.0') {
    versionInfo.isUnknown = true
    versionInfo.status = 'error'
  } else {
    versionInfo.status = 'idle'
    versionInfo.isUnknown = false
    if (compareVer(versionInfo.version, versionInfo.newVersion.version) != -1) {
      versionInfo.isLatest = true
    }
  }

  versionActions.setVersionInfo(versionInfo)

  if (!versionInfo.isLatest && !silent) {
    if (versionInfo.isUnknown) {
      const time = await getIgnoreVersionFailTipTime()
      if (Date.now() - time < 7 * 86400000) return
      saveIgnoreVersionFailTipTime(Date.now())
      showModal()
    } else if (versionInfo.newVersion.version != (await getIgnoreVersion())) {
      showModal()
    }
  }
  // console.log(compareVer(process.versions.app, versionInfo.version))
  // console.log(process.versions.app, versionInfo.version)
}

export const downloadUpdate = () => {
  versionActions.setVersionInfo({ status: 'downloading' })
  versionActions.setProgress({ total: 0, current: 0 })
  const version = versionState.versionInfo.newVersion!.version
  log.info(`[Update] Starting download for version ${version}`)

  downloadNewVersion(
    version,
    (total: number, current: number) => {
      versionActions.setProgress({ total, current })
    }
  )
    .then(() => {
      versionActions.setVersionInfo({ status: 'downloaded' })
      log.info(`[Update] Download completed for version ${version}`)
    })
    .catch((err: any) => {
      versionActions.setVersionInfo({ status: 'error' })
      log.error(`[Update] Download failed for version ${version}:`, err?.message || err || 'Unknown error')
    })
}

export const setIgnoreVersion = (version: InitState['ignoreVersion']) => {
  versionActions.setIgnoreVersion(version)
  saveIgnoreVersion(version)
}
