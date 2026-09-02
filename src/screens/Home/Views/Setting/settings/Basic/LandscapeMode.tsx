import { memo } from 'react'

import { StyleSheet, View } from 'react-native'

import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { applyOrientationToAll } from '@/navigation'

const MODE_LIST = [
  { key: 'tablet' as const, labelKey: 'landscape_mode_tablet' },
  { key: 'car' as const, labelKey: 'landscape_mode_car' },
]

type ModeKey = 'car' | 'tablet'

export default memo(() => {
  const t = useI18n()
  const lockLandscape = useSettingValue('common.lockLandscape')
  const isCarMode = useSettingValue('common.isCarMode')
  const activeKey: ModeKey = isCarMode ? 'car' : 'tablet'

  // 「开启」是唯一的横屏控制：强制锁定横屏（无法重力感应旋转）
  const handleToggle = (enabled: boolean) => {
    updateSetting({ 'common.lockLandscape': enabled })
    // 方向以 RNN 声明式 orientation 为唯一机制；切换开关时一次性同步所有已挂载屏幕，
    // 当前界面与其它已挂载界面立即按新策略旋转（不会卡在旧方向 / 闪一下）。
    applyOrientationToAll()
  }

  // 平板/车机仅为横屏下的 UI 风格选择，不影响屏幕方向
  const handleModeSelect = (key: ModeKey) => {
    const val = key === 'car'
    updateSetting({ 'common.isCarMode': val })
  }

  return (
    <View style={styles.row}>
      <Text style={styles.title} numberOfLines={1}>
        {t('setting_basic_lock_landscape')}
      </Text>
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
    </View>
  )
})

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 25,
    marginBottom: 18,
  },
  title: {
    marginLeft: -10,
    marginRight: 14,
  },
  list: {
    flexDirection: 'row',
    flexShrink: 0,
  },
})
