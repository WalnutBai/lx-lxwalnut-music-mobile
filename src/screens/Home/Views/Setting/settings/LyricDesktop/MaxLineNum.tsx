import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setDesktopLyricMaxLineNum } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import LyricSlider from './LyricSlider'

const MIN = 1
const MAX = 8
const DEFAULT = 5

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const stored = useSettingValue('desktopLyric.maxLineNum')
  const value = Math.min(MAX, Math.max(MIN, Number.isFinite(stored) ? stored : DEFAULT))

  return (
    <LyricSlider
      label={t('setting_lyric_desktop_maxlineNum')}
      labelEn="Lines"
      value={value}
      min={MIN}
      max={MAX}
      step={1}
      active={value !== DEFAULT}
      last={last}
      onCommit={(next) => {
        void setDesktopLyricMaxLineNum(next).then(() => {
          updateSetting({ 'desktopLyric.maxLineNum': next })
        })
      }}
    />
  )
})
