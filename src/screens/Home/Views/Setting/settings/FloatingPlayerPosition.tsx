import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'

const MARGIN_MIN = -100
const MARGIN_MAX = 100

export default memo(() => (
  <>
    <SliderSettingItem
      settingKey="player.floatingPlayerLeftMargin"
      title="setting_player_floating_left_margin"
      min={MARGIN_MIN}
      max={MARGIN_MAX}
      step={1}
      fallback={0}
      clampToRange={false}
    />
    <SliderSettingItem
      settingKey="player.floatingPlayerBottomMargin"
      title="setting_player_floating_bottom_margin"
      min={MARGIN_MIN}
      max={MARGIN_MAX}
      step={1}
      fallback={0}
      clampToRange={false}
    />
  </>
))
