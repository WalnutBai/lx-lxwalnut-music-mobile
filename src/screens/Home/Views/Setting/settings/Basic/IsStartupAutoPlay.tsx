import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem settingKey="player.startupAutoPlay" label="setting_basic_startup_auto_play" />
))
