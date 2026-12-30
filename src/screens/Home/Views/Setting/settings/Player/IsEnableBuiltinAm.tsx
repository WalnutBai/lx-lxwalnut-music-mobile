import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '@/screens/Home/Views/Setting/components/CheckBoxItem'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle } from '@/utils/tools'

export default memo(() => {
  const enabled = useSettingValue('player.builtinAmApi')
  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label="开启内置AM接口"
        helpDesc="开启后使用内置 AM 接口取流；关闭时使用聆澜 API"
        onChange={(value) => {
          updateSetting({ 'player.builtinAmApi': value })
        }}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
