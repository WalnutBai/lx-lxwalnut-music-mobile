import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { memo } from 'react'
import { View } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'

import CheckBoxItem from '../components/CheckBoxItem'

export default memo(() => {
  const t = useI18n()
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const setIsFixedBottomPlayer = (isFixedBottomPlayer: boolean) => {
    updateSetting({ 'player.isFixedBottomPlayer': isFixedBottomPlayer })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={isFixedBottomPlayer}
        label={t('setting_player_fixed_bottom_player')}
        onChange={setIsFixedBottomPlayer}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
