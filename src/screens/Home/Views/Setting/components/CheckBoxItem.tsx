import { memo } from 'react'

import { View } from 'react-native'

import CheckBox, { type CheckBoxProps } from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

export default memo((props: CheckBoxProps) => {
  // 左缩进 × 阻尼页缩放（见 getPageScaleSoft）：手机 k=1 与原值一致
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return (
    <View style={[styles.container, { paddingLeft: Math.round(25 * k) }]}>
      <CheckBox {...props} />
    </View>
  )
})

const styles = createStyle({
  container: {
    // paddingLeft 运行时按页缩放计算（原 25）
  },
})
