import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const OPACITY_MIN = 30
const OPACITY_MAX = 100

export default memo(() => (
  <SliderSettingItem
    settingKey="theme.bottomPlayerBgOpacity"
    title="setting_basic_theme_bottom_player_bg_opacity"
    min={OPACITY_MIN}
    max={OPACITY_MAX}
    step={1}
    fallback={OPACITY_MIN}
    suffix="%"
  />
))
