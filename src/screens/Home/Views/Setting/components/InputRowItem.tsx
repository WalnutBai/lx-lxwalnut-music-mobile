import { memo } from 'react'
import { View } from 'react-native'

import InputItem, { type InputItemProps } from './InputItem'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'

export interface InputRowItemProps extends Omit<InputItemProps, 'label' | 'compact'> {
  label: string
}

/**
 * 左标签 + 右输入框。内部复用 InputItem 的 compact 模式，
 * 与设置页「最大缓存大小」等既有左右布局保持一致。
 */
export default memo(({ label, ...props }: InputRowItemProps) => {
  return (
    <View style={styles.row}>
      <Text style={styles.label} size={14} numberOfLines={1}>
        {label}
      </Text>
      <View style={styles.inputSlot}>
        <InputItem compact label="" {...props} />
      </View>
    </View>
  )
})

const styles = createStyle({
  row: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 25,
    marginBottom: 15,
  },
  label: {
    flexShrink: 1,
    paddingRight: 8,
  },
  inputSlot: {
    width: 104,
    flexShrink: 0,
    marginTop: 7,
  },
})
