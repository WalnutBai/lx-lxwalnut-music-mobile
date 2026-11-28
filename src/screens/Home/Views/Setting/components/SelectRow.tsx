import { memo, useRef } from 'react'

import { TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import Select, { type SelectType } from './Select'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'

interface Props {
  label: string
  options: readonly { id: string; label: string }[]
  activeId: string
  onSelect: (id: string) => void
  minWidth?: number
  disabled?: boolean
}

export default memo(({ label, options, activeId, onSelect, minWidth, disabled }: Props) => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)
  const selectRef = useRef<SelectType>(null)

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => selectRef.current?.show()}
      style={[
        styles.row,
        {
          minHeight: s(44),
          paddingLeft: s(16),
          paddingRight: s(16),
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
      <View pointerEvents="none">
        <Select
          ref={selectRef}
          options={options}
          activeId={activeId}
          onSelect={onSelect}
          minWidth={minWidth}
          disabled={disabled}
        />
      </View>
    </TouchableOpacity>
  )
})

const styles = createStyle({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    flexShrink: 1,
    marginRight: 8,
  },
})
