import { memo, useMemo } from 'react'

import SelectItem from '../../components/SelectItem'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'

type DrawerPosition = LX.AppSetting['common.drawerLayoutPosition']

export default memo(() => {
  const t = useI18n()
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')

  const options = useMemo(
    () => [
      { id: 'left', label: t('setting_basic_drawer_layout_position_left') },
      { id: 'right', label: t('setting_basic_drawer_layout_position_right') },
    ],
    [t]
  )

  return (
    <SelectItem
      label={t('setting_basic_drawer_layout_position')}
      options={options}
      activeId={drawerLayoutPosition}
      onSelect={(id) => {
        updateSetting({ 'common.drawerLayoutPosition': id as DrawerPosition })
      }}
    />
  )
})
