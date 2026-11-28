import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem
    settingKey="common.useSystemFileSelector"
    label="setting_basic_use_system_file_selector"
  />
))
