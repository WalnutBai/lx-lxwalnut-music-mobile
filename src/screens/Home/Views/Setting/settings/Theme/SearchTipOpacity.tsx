import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const OPACITY_MIN = 0
const OPACITY_MAX = 100
// 2026-12-03: 默认 50%（磨砂感与可读性平衡，用户验收后从 90% 下调）。
const OPACITY_DEFAULT = 50

/**
 * Frosted-glass tint opacity of the search suggestion dropdown.
 * 100 = fully opaque popup (blur layer skipped), 0 = pure frosted glass with no tint.
 */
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
