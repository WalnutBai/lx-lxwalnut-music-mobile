import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const RADIUS_MIN = 16
const RADIUS_MAX = 32

export default memo(() => (
  <SliderSettingItem
    settingKey="theme.bottomPlayerBgRadius"
    title="setting_basic_theme_bottom_player_bg_radius"
    min={RADIUS_MIN}
    max={RADIUS_MAX}
    step={1}
    fallback={RADIUS_MIN}
    suffix="px"
  />
))
