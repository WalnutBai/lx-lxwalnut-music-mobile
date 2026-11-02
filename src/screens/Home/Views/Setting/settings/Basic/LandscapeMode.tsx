import { memo, useMemo } from 'react'

import SelectItem from '../../components/SelectItem'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { applyOrientationToAll } from '@/navigation'

type ModeKey = 'off' | 'tablet' | 'car'

export default memo(() => {
  const t = useI18n()
  const lockLandscape = useSettingValue('common.lockLandscape')
  const isCarMode = useSettingValue('common.isCarMode')

  const activeKey: ModeKey = lockLandscape ? (isCarMode ? 'car' : 'tablet') : 'off'

  const options = useMemo(
    () => [
      { id: 'off', label: t('landscape_mode_off') },
      { id: 'tablet', label: t('landscape_mode_tablet') },
      { id: 'car', label: t('landscape_mode_car') },
    ],
    [t]
  )

  const handleSelect = (id: string) => {
    const key = id as ModeKey
    if (key === 'off') {
      if (!lockLandscape) return
      updateSetting({ 'common.lockLandscape': false })
    } else {
      updateSetting({ 'common.lockLandscape': true, 'common.isCarMode': key === 'car' })
    }
    applyOrientationToAll()
  }

  return (
    <SelectItem
      label={t('setting_basic_lock_landscape')}
      options={options}
      activeId={activeKey}
      onSelect={handleSelect}
    />
  )
})
