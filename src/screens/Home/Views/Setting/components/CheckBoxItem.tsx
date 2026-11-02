import { memo } from 'react'

import { View } from 'react-native'

import CheckBox, { type CheckBoxProps } from '@/components/common/CheckBox'
import { createStyle } from '@/utils/tools'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

export default memo((props: CheckBoxProps) => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return (
    <View style={[styles.container, { paddingLeft: Math.round(16 * k) }]}>
      <CheckBox {...props} />
    </View>
  )
})

const styles = createStyle({
  container: {
  },
})
