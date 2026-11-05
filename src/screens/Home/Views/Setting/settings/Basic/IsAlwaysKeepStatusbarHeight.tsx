import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem
    settingKey="common.alwaysKeepStatusbarHeight"
    label="setting_basic_always_keep_statusbar_height"
  />
))
