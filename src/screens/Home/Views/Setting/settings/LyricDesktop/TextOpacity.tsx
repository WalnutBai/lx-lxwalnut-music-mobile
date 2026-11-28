import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'
import { setDesktopLyricAlpha } from '@/core/desktopLyric'

export default memo(() => (
  <SliderSettingItem
    settingKey="desktopLyric.style.opacity"
    title="setting_lyric_desktop_text_opacity"
    min={10}
    max={100}
    step={2}
    onCommit={setDesktopLyricAlpha}
  />
))
