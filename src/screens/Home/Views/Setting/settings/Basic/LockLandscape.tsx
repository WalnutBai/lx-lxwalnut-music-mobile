import { updateSetting } from '@/core/common'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { setScreenOrientation } from '@/utils/nativeModules/utils'
import { useI18n } from '@/lang'
import { Navigation } from 'react-native-navigation'

import CheckBoxItem from '../../components/CheckBoxItem'

export default memo(() => {
  const lockLandscape = useSettingValue('common.lockLandscape')
  const t = useI18n()

  const setLockLandscape = (value: boolean) => {
    updateSetting({ 'common.lockLandscape': value })
    setScreenOrientation(value ? 'landscape' : 'auto')

    // Update RNN default orientation to allow auto-rotate when unlocked
    Navigation.setDefaultOptions({
      layout: {
        orientation: value ? ['landscape'] : undefined,
      },
    })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={lockLandscape}
        label={t('setting_basic_lock_landscape')}
        onChange={setLockLandscape}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
