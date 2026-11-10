import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem
    settingKey="common.showSidebarFooter"
    label="setting_basic_sidebar_footer"
  />
))
