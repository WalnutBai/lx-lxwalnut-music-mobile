import { AppState } from 'react-native'
import { updateSetting as mergeSetting } from '@/config/setting'
import state from './state'
import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import { log } from '@/utils/log'

const SAVE_DELAY = 500

let saveTimer: ReturnType<typeof setTimeout> | null = null
let savePending = false
let settingWriteTail: Promise<void> = Promise.resolve()
let latestSettingWrite = settingWriteTail

const flushSetting = (requireSuccess = false): Promise<void> => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!savePending) return requireSuccess ? latestSettingWrite : settingWriteTail
  savePending = false
  const snapshot = state.setting
  latestSettingWrite = settingWriteTail.then(() => saveData(storageDataPrefix.setting, snapshot))
  settingWriteTail = latestSettingWrite.catch((err: unknown) => {
    if (latestSettingWrite === current) savePending = true
    log.error(`SETTING save_failed reason=${err instanceof Error ? err.message : String(err)}`)
  })
  const current = latestSettingWrite
  return requireSuccess ? current : settingWriteTail
}

const scheduleSettingSave = () => {
  savePending = true
  if (saveTimer) return
  saveTimer = setTimeout(flushSetting, SAVE_DELAY)
}

AppState.addEventListener('change', (next) => {
  if (next !== 'active') flushSetting()
})

export default {
  initSetting(newSetting: LX.AppSetting) {
    state.setting = newSetting
  },
  updateSetting(newSetting: Partial<LX.AppSetting>, origin?: 'webdav') {
    const result = mergeSetting(newSetting)
    state.setting = result.setting
    global.state_event.configUpdated(result.updatedSettingKeys, result.updatedSetting, origin)
    scheduleSettingSave()
  },
  flushSetting,
}
