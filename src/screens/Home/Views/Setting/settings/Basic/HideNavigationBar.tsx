import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSwitch from '../../prts/AkSwitch'

export default memo(() => {
  const t = useI18n()
  const hideNavigationBar = useSettingValue('common.hideNavigationBar')
  const hideStatusBar = useSettingValue('common.hideStatusBar')

  return (
    <>
      <AkRow
        label={t('setting_other_hide_navigation_bar')}
        right={
          <AkSwitch
            value={hideNavigationBar}
            onChange={(value) => {
              updateSetting({ 'common.hideNavigationBar': value })
            }}
          />
        }
      />
      <AkRow
        label={t('setting_other_hide_status_bar')}
        right={
          <AkSwitch
            value={hideStatusBar}
            onChange={(value) => {
              updateSetting({ 'common.hideStatusBar': value })
            }}
          />
        }
      />
    </>
  )
})
