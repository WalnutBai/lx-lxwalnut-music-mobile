import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setShowDesktopLyricToggleAnima } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import SwitchRow from './SwitchRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const value = useSettingValue('desktopLyric.showToggleAnima')

  return (
    <SwitchRow
      label={t('setting_lyric_desktop_toggle_anima')}
      labelEn="Toggle Animation"
      value={value}
      last={last}
      onChange={(next) => {
        void setShowDesktopLyricToggleAnima(next).then(() => {
          updateSetting({ 'desktopLyric.showToggleAnima': next })
        })
      }}
    />
  )
})
