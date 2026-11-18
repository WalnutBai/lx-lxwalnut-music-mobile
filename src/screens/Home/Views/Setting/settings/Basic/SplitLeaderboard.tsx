import { memo } from 'react'

import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

export default memo(() => (
  <ToggleSettingItem
    settingKey="common.splitLeaderboard"
    label="setting_basic_split_leaderboard"
  />
))
