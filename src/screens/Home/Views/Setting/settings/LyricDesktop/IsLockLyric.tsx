import { memo } from 'react'
import { updateSetting } from '@/core/common'
import { toggleDesktopLyricLock } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import SwitchRow from './SwitchRow'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const value = useSettingValue('desktopLyric.isLock')

  return (
    <SwitchRow
      label={t('setting_lyric_desktop_lock')}
      labelEn="Lock"
      value={value}
      last={last}
      onChange={(next) => {
        void toggleDesktopLyricLock(next).then(() => {
          updateSetting({ 'desktopLyric.isLock': next })
        })
      }}
    />
  )
})
