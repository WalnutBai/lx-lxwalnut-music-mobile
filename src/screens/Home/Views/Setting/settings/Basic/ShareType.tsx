import { memo, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'

type ShareType = LX.AppSetting['common.shareType']

export default memo(({ last = false }: { last?: boolean }) => {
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
    <AkRow
      label={t('setting_basic_share_type')}
      labelEn="SHARE"
      last={last}
      active
      right={
        <AkSeg
          options={options}
          activeId={shareType}
          onSelect={(id) => {
            updateSetting({ 'common.shareType': id as ShareType })
          }}
        />
      }
    />
  )
})
