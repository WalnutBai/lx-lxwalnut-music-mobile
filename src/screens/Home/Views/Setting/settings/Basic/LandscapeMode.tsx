import { memo, useMemo } from 'react'

import SelectItem from '../../components/SelectItem'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { applyOrientationToAll } from '@/navigation'
import { applyLandscapeOrientation, isLandscapeEnvironment } from '@/utils/landscape'
import ToggleSettingItem from '@/components/setting/ToggleSettingItem'

type ModeKey = 'off' | 'tablet' | 'car'

export default memo(() => {
  const t = useI18n()
  const lockLandscape = useSettingValue('common.lockLandscape')
  const isCarMode = useSettingValue('common.isCarMode')
  const autoLandscapeOn = useSettingValue('common.autoLandscapeOnCar')

  // 自动横屏生效时不能把“关闭”显示为选中态，否则 Select 的 active 项不会回调 onSelect。
  // 'auto' 不在 options 中，因此三档均不勾选，点击“关闭”可以真正退出自动横屏。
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
      // “关闭”必须同时关闭车载/大屏自动横屏，确保自动横屏生效时用户能退出。
      updateSetting({ 'common.lockLandscape': false, 'common.autoLandscapeOnCar': false })
    } else {
      updateSetting({ 'common.lockLandscape': true, 'common.isCarMode': key === 'car' })
    }
    applyLandscapeOrientation()
    applyOrientationToAll()
  }

  return (
    <>
      <SelectItem
        label={t('setting_basic_lock_landscape')}
        options={options}
        activeId={activeKey}
        onSelect={handleSelect}
      />
      <ToggleSettingItem
        settingKey="common.autoLandscapeOnCar"
        label="setting_basic_auto_landscape_on_car"
        onChange={(value) => {
          updateSetting({ 'common.autoLandscapeOnCar': value })
          applyLandscapeOrientation()
          applyOrientationToAll()
        }}
      />
    </>
  )
})
