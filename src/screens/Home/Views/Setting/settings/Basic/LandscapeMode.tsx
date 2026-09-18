import { memo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { applyOrientationToAll } from '@/navigation'

const MODE_LIST = [
  { key: 'tablet' as const, labelKey: 'landscape_mode_tablet' as const },
  { key: 'car' as const, labelKey: 'landscape_mode_car' as const },
]

type ModeKey = 'car' | 'tablet'

export default memo(() => {
  const t = useI18n()
  const lockLandscape = useSettingValue('common.lockLandscape')
  const isCarMode = useSettingValue('common.isCarMode')
  const activeKey: ModeKey = isCarMode ? 'car' : 'tablet'

  const handleToggle = (enabled: boolean) => {
    updateSetting({ 'common.lockLandscape': enabled })
    applyOrientationToAll()
  }

  const handleModeSelect = (key: ModeKey) => {
    const val = key === 'car'
    updateSetting({ 'common.isCarMode': val })
  }

  return (
    <SubTitle title={t('setting_basic_lock_landscape')}>
      <View style={styles.list}>
        <CheckBox
          marginRight={8}
          check={lockLandscape}
          label={t('landscape_mode_on')}
          onChange={handleToggle}
        />
        {MODE_LIST.map(({ key, labelKey }) => (
          <CheckBox
            key={key}
            marginRight={8}
            check={activeKey === key}
            label={t(labelKey)}
            onChange={() => handleModeSelect(key)}
            need
          />
        ))}
      </View>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
})
