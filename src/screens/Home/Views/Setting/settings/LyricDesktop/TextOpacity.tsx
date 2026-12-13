import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setDesktopLyricAlpha } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import LyricSlider from './LyricSlider'

const MIN = 10
const MAX = 100
const DEFAULT = 100

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const stored = useSettingValue('desktopLyric.style.opacity')
  const value = Math.min(MAX, Math.max(MIN, Number.isFinite(stored) ? stored : DEFAULT))

  return (
    <LyricSlider
      label={t('setting_lyric_desktop_text_opacity')}
      labelEn="Alpha"
      value={value}
      min={MIN}
      max={MAX}
      step={2}
      suffix="%"
      active={value !== DEFAULT}
      last={last}
      onCommit={(next) => {
        void setDesktopLyricAlpha(next).then(() => {
          updateSetting({ 'desktopLyric.style.opacity': next })
        })
      }}
    />
  )
})
