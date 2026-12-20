import { memo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSwitch from '../../prts/AkSwitch'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('common.immersiveFullscreen') !== false

  return (
    <AkRow
      label={t('setting_other_immersive_fullscreen')}
      labelEn="FULLSCREEN"
      right={
        <AkSwitch
          value={enabled}
          onChange={(value) => updateSetting({ 'common.immersiveFullscreen': value })}
        />
      }
    />
  )
})
