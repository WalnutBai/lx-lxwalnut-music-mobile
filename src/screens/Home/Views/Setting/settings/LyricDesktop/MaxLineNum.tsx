import { memo } from 'react'

import SliderSettingItem from '@/components/setting/SliderSettingItem'
import { setDesktopLyricMaxLineNum } from '@/core/desktopLyric'

export default memo(() => (
  <SliderSettingItem
    settingKey="desktopLyric.maxLineNum"
    title="setting_lyric_desktop_maxlineNum"
    min={1}
    max={8}
    step={1}
    onCommit={setDesktopLyricMaxLineNum}
  />
))
