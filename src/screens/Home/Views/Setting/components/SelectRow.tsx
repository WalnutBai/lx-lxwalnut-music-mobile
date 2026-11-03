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

/**
 * 「左标题 + 右下拉」的一整行。
 *
 * 2026-11-03 用户指出：设置里有些行必须点右侧的当前值才能弹下拉，而「语言 / 分享方式 /
 * 强制横屏」那些行是**点整行**就弹 —— 交互不统一。
 *
 * 这里把「整行可点」封成一个组件：右侧触发器 `pointerEvents="none"`，触摸统一由外层
 * `TouchableOpacity` 处理（点标题、点空白、点当前值，全都走同一个 `show()`）。
 * 所有自定义「row + Select」的地方都应改用这个组件，不要再自己拼一行。
 */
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
