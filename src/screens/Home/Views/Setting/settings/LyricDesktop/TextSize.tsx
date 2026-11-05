import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'
import { setDesktopLyricTextSize } from '@/core/desktopLyric'

export default memo(() => (
  <SliderSettingItem
    settingKey="desktopLyric.style.fontSize"
    title="setting_lyric_desktop_text_size"
    min={100}
    max={500}
    step={2}
    onCommit={setDesktopLyricTextSize}
  />
))
