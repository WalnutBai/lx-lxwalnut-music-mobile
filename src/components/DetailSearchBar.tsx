import { memo, useRef } from 'react'
import { StyleSheet, TextInput as RNTextInput, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'

/**
 * 详情页顶部搜索框（歌单 / 榜单 / 专辑 / 歌手共用一份）。
 *
 * ⚠️ 2026-11-05 用户要求：控制卡里那颗搜索按钮删掉、搜索改到顶部，且
 * **原来的那条搜索行必须一起删掉** —— 本组件就是唯一的那一个输入框（真实可输入），
 * `DetailHeader` 里已经强制 `showSearchBar={false}`，不会再出现第二个。
 *
 * 样式抄「搜索」页那颗搜索框（`Vertical/SearchPage.tsx` 的 `searchBox`）：
 * `surface` 面 + hairline 描边 + 胶囊圆角 + 左侧放大镜 + 有内容时右侧清除。
 */
export interface DetailSearchBarProps {
  placeholder: string
  value: string
  onChangeText: (text: string) => void
  /** 精确 / 模糊搜索切换；不传就不显示那颗图标 */
  onToggleSearchMode?: () => void
  isFuzzySearch?: boolean
}

export default memo(
  ({ placeholder, value, onChangeText, onToggleSearchMode, isFuzzySearch }: DetailSearchBarProps) => {
    const theme = useTheme()
    const surface = useSurface()
    const inputRef = useRef<RNTextInput>(null)

    return (
      <View
        style={[
          styles.box,
          {
            backgroundColor: surface.surface,
            borderColor: surface.border,
            borderWidth: StyleSheet.hairlineWidth,
          },
        ]}
      >
        <Icon name="search-2" size={16} color={theme['c-font-label']} />
        <RNTextInput
          ref={inputRef}
          style={[styles.input, { color: theme['c-font'] }]}
          placeholder={placeholder}
          placeholderTextColor={theme['c-font-label']}
          value={value}
          returnKeyType="search"
          onChangeText={onChangeText}
        />
        {value ? (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => onChangeText('')}
            style={styles.sideBtn}
            accessibilityRole="button"
            accessibilityLabel="清除"
          >
            <Icon name="close" size={16} color={theme['c-font-label']} />
          </TouchableOpacity>
        ) : null}
        {onToggleSearchMode ? (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onToggleSearchMode}
            style={styles.sideBtn}
            accessibilityRole="button"
            accessibilityLabel={isFuzzySearch ? '模糊搜索' : '精确搜索'}
          >
            <Icon
              name="search-2"
              size={16}
              color={isFuzzySearch ? theme['c-font-label'] : theme['c-primary']}
            />
          </TouchableOpacity>
        ) : null}
      </View>
    )
  }
)

const styles = createStyle({
  /** 与搜索页 `searchBox` 同款；高度 = 返回键直径 34，才能和圆钮同中线 */
  box: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    borderRadius: 999,
    paddingHorizontal: 12,
  },
  input: {
    flex: 1,
    height: '100%',
    marginLeft: 8,
    padding: 0,
    fontSize: 14,
  },
  sideBtn: {
    paddingLeft: 6,
  },
})
