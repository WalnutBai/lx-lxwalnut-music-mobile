import { memo, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'

type DrawerPosition = LX.AppSetting['common.drawerLayoutPosition']

export default memo(({ last = false }: { last?: boolean }) => {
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
    <AkRow
      label={t('setting_basic_drawer_layout_position')}
      last={last}
      active
      right={
        <AkSeg
          options={options}
          activeId={drawerLayoutPosition}
          onSelect={(id) => {
            updateSetting({ 'common.drawerLayoutPosition': id as DrawerPosition })
          }}
        />
      }
    />
  )
})
