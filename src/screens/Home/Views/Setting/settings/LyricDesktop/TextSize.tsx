import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setDesktopLyricTextSize } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import LyricSlider from './LyricSlider'

const MIN = 100
const MAX = 500
const DEFAULT = 180

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const stored = useSettingValue('desktopLyric.style.fontSize')
  const value = Math.min(MAX, Math.max(MIN, Number.isFinite(stored) ? stored : DEFAULT))

  return (
    <LyricSlider
      label={t('setting_lyric_desktop_text_size')}
      labelEn="Size"
      value={value}
      min={MIN}
      max={MAX}
      step={2}
      active={value !== DEFAULT}
      last={last}
      onCommit={(next) => {
        void setDesktopLyricTextSize(next).then(() => {
          updateSetting({ 'desktopLyric.style.fontSize': next })
        })
      }}
    />
  )
})
