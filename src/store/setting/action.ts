import { AppState } from 'react-native'
import { updateSetting as mergeSetting } from '@/config/setting'
import state from './state'
import { storageDataPrefix } from '@/config/constant'
import { saveData } from '@/plugins/storage'
import { log } from '@/utils/log'

const SAVE_DELAY = 500

let saveTimer: ReturnType<typeof setTimeout> | null = null
let savePending = false

const flushSetting = () => {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  if (!savePending) return
  savePending = false
  void saveData(storageDataPrefix.setting, state.setting).catch((err: any) => {
    savePending = true
    log.error(`SETTING save_failed reason=${err?.message ?? err}`)
  })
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
  updateSetting(newSetting: Partial<LX.AppSetting>) {
    const result = mergeSetting(newSetting)
    state.setting = result.setting
    global.state_event.configUpdated(result.updatedSettingKeys, result.updatedSetting)
    scheduleSettingSave()
  },
  flushSetting,
}
