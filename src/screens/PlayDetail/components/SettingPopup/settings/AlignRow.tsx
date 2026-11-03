import { useRef } from 'react'

import { StyleSheet, TouchableOpacity, View } from 'react-native'

import Text from '../PopupText'
import Select, { type SelectType } from '@/screens/Home/Views/Setting/components/Select'

interface Props {
  label: string
  options: readonly { id: string; label: string }[]
  activeId: string
  onSelect: (id: string) => void
}

/**
 * 播放详情设置里的「左标题 + 右下拉」一行（歌词对齐 / 迷你歌词对齐共用）。
 *
 * 2026-11-03 用户要求：迷你歌词对齐方式改成和歌词对齐方式一样的**下拉条**，不再是
 * 三个勾选项。整行可点（右侧下拉只负责显示，`pointerEvents="none"`）。
 */
export default ({ label, options, activeId, onSelect }: Props) => {
  const selectRef = useRef<SelectType>(null)

  return (
    <View style={styles.container}>
      <TouchableOpacity
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => selectRef.current?.show()}
        style={styles.row}
      >
        <Text>{label}</Text>
        <View pointerEvents="none">
          <Select
            ref={selectRef}
            options={options}
            activeId={activeId}
            onSelect={onSelect}
            minWidth={110}
          />
        </View>
      </TouchableOpacity>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingTop: 5,
    paddingBottom: 5,
  },
  row: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
})
