import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { memo } from 'react'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const val = useSettingValue('common.useSystemFileSelector')

  return (
    <CheckBoxItem
      check={val}
      label={t('setting_basic_use_system_file_selector')}
      onChange={(useSystemFileSelector) => {
        updateSetting({ 'common.useSystemFileSelector': useSystemFileSelector })
      }}
    />
  )
})
