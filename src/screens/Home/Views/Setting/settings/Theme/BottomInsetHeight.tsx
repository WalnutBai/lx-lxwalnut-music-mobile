import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const INSET_MIN = 0
const INSET_MAX = 40

export default memo(() => (
  <SliderSettingItem
    settingKey="common.bottomInsetHeight"
    title="setting_basic_theme_bottom_inset_height"
    min={INSET_MIN}
    max={INSET_MAX}
    step={1}
    fallback={INSET_MIN}
    formatValue={(value) => `${value}dp`}
  />
))
