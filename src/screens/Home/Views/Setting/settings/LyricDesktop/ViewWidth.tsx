import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setDesktopLyricWidth } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import LyricSlider from './LyricSlider'

const MIN = 5
const MAX = 100
const DEFAULT = 100

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const stored = useSettingValue('desktopLyric.width')
  const value = Math.min(MAX, Math.max(MIN, Number.isFinite(stored) ? stored : DEFAULT))

  return (
    <LyricSlider
      label={t('setting_lyric_desktop_view_width')}
      labelEn="Width"
      value={value}
      min={MIN}
      max={MAX}
      step={1}
      suffix="%"
      active={value !== DEFAULT}
      last={last}
      onCommit={(next) => {
        void setDesktopLyricWidth(next).then(() => {
          updateSetting({ 'desktopLyric.width': next })
        })
      }}
    />
  )
})
