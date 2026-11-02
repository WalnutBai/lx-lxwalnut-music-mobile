import { memo, useMemo } from 'react'

import SelectItem from '../../components/SelectItem'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

type ShareType = LX.AppSetting['common.shareType']

export default memo(() => {
  const t = useI18n()
  const shareType = useSettingValue('common.shareType')

  const options = useMemo(
    () => [
      { id: 'system', label: t('setting_basic_share_type_system') },
      { id: 'clipboard', label: t('setting_basic_share_type_clipboard') },
    ],
    [t]
  )

  return (
    <SelectItem
      label={t('setting_basic_share_type')}
      options={options}
      activeId={shareType}
      onSelect={(id) => {
        updateSetting({ 'common.shareType': id as ShareType })
      }}
    />
  )
})
