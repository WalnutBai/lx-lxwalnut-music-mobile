import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'
import { setDesktopLyricWidth } from '@/core/desktopLyric'

export default memo(() => (
  <SliderSettingItem
    settingKey="desktopLyric.width"
    title="setting_lyric_desktop_view_width"
    min={5}
    max={100}
    step={1}
    onCommit={setDesktopLyricWidth}
  />
))
