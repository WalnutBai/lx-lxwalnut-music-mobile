import { memo, useMemo } from 'react'

import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { applyOrientationToAll } from '@/navigation'
import { applyLandscapeOrientation, isLandscapeEnvironment } from '@/utils/landscape'
import { useSettingValue } from '@/store/setting/hook'
import AkRow from '../../prts/AkRow'
import AkSeg from '../../prts/AkSeg'
import AkSwitch from '../../prts/AkSwitch'

type ModeKey = 'off' | 'tablet' | 'car'

export default memo(({ last = false }: { last?: boolean }) => {
  const t = useI18n()
  const lockLandscape = useSettingValue('common.lockLandscape')
  const isCarMode = useSettingValue('common.isCarMode')
  const autoLandscapeOn = useSettingValue('common.autoLandscapeOnCar')

  const autoLandscapeActive = !lockLandscape && autoLandscapeOn && isLandscapeEnvironment()
  const activeKey: string = lockLandscape
    ? isCarMode
      ? 'car'
      : 'tablet'
    : autoLandscapeActive
      ? 'auto'
      : 'off'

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
      updateSetting({ 'common.lockLandscape': false, 'common.autoLandscapeOnCar': false })
    } else {
      updateSetting({ 'common.lockLandscape': true, 'common.isCarMode': key === 'car' })
    }
    applyLandscapeOrientation()
    applyOrientationToAll()
  }

  const handleAutoChange = (value: boolean) => {
    updateSetting({ 'common.autoLandscapeOnCar': value })
    applyLandscapeOrientation()
    applyOrientationToAll()
  }

  return (
    <>
      <AkRow
        label={t('setting_basic_lock_landscape')}
        labelEn="LANDSCAPE"
        active
        right={<AkSeg options={options} activeId={activeKey} onSelect={handleSelect} />}
      />
      <AkRow
        label={t('setting_basic_auto_landscape_on_car')}
        labelEn="AUTO CAR"
        last={last}
        right={<AkSwitch value={autoLandscapeOn} onChange={handleAutoChange} />}
      />
    </>
  )
})
