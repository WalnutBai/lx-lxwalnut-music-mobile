import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { setDesktopLyricSingleLine } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import SwitchRow from './SwitchRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const value = useSettingValue('desktopLyric.isSingleLine')

  return (
    <SwitchRow
      label={t('setting_lyric_desktop_single_line')}
      labelEn="Single Line"
      value={value}
      last={last}
      onChange={(next) => {
        void setDesktopLyricSingleLine(next).then(() => {
          updateSetting({ 'desktopLyric.isSingleLine': next })
        })
      }}
    />
  )
})
