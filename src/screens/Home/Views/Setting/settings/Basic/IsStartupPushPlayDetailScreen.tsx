import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem
    settingKey="player.startupPushPlayDetailScreen"
    label="setting_basic_startup_push_play_detail_screen"
  />
))
