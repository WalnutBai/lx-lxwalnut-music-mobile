import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const OPACITY_MIN = 0
const OPACITY_MAX = 100
const OPACITY_DEFAULT = 70

export default memo(() => (
  <SliderSettingItem
    settingKey="theme.searchTipOpacity"
    title="setting_basic_theme_search_tip_opacity"
    min={OPACITY_MIN}
    max={OPACITY_MAX}
    step={1}
    fallback={OPACITY_DEFAULT}
    formatValue={(value) => `${value}%`}
  />
))
