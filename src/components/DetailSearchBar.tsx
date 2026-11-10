import { memo, useRef } from 'react'
import { StyleSheet, TextInput as RNTextInput, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { getIconSize } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { CUSTOM_FONT_FAMILY } from '@/utils/nativeModules/font'

/**
 * 详情页顶部搜索框（歌单 / 榜单 / 专辑 / 歌手共用一份）。
 *
 * ⚠️ 2026-11-05 用户要求：
 * 1. 控制卡里那颗搜索按钮删掉、搜索改到顶部，并且**原来那条搜索行也必须删掉**
 *    （`DetailHeader` 已强制 `showSearchBar={false}`），本组件是唯一那个输入框；
 * 2. **实时搜索**：每一个字符都直接回传给页面的 `searchText`，不需要回车、不需要点任何按钮；
 * 3. 框内只保留两枚图标：左侧放大镜（标识）、有内容时的右侧清除。
 *    之前右侧那颗「模糊/精确切换」用的也是放大镜，看起来像多出一个搜索按钮，已删。
 *
 * 样式抄「搜索」页那颗搜索框（`Vertical/SearchPage.tsx` 的 `searchBox`）：
 * `surface` 面 + hairline 描边 + 胶囊圆角；高度 = 返回键直径 34，和圆钮同中线。
 */
export interface DetailSearchBarProps {
  placeholder: string
  value: string
  onChangeText: (text: string) => void
}

export default memo(({ placeholder, value, onChangeText }: DetailSearchBarProps) => {
  const theme = useTheme()
  const surface = useSurface()
  // 2026-11-08：详情页搜索框也要跟随主题自定义字体（原来只换了颜色，字体没换）
  const customFontFamily = theme['font-family'] ? CUSTOM_FONT_FAMILY : undefined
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
      <Icon name="search-2" rawSize={getIconSize(15)} color={theme['c-font-label']} />
      <RNTextInput
        ref={inputRef}
        style={[
          styles.input,
          { color: theme['c-font'] },
          customFontFamily ? { fontFamily: customFontFamily } : null,
        ]}
        placeholder={placeholder}
        placeholderTextColor={theme['c-font-label']}
        placeholderTextStyle={customFontFamily ? { fontFamily: customFontFamily } : undefined}
        value={value}
        returnKeyType="search"
        // 实时搜索：输入即过滤，没有任何提交/按钮依赖
        onChangeText={onChangeText}
      />
      {value ? (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => onChangeText('')}
          style={styles.sideBtn}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="清除"
        >
          {/*
            2026-11-05 用户：「那个叉号太大，特别特别大」。
            ① 尺寸 16 → 12（胶囊高 34，叉号不该和输入框里的字抢视觉重量）；
            ② 缩放改走 `getIconSize` 而不是 `Icon` 默认的 `scaleSizeW`：
               后者是 3.1 封顶的像素 scale，大 dp 宽设备上会把图标放大到文字的 2.4 倍
               （项目里图标统一用 `rawSize` + `getIconSize` 就是为了这个，见 pixelRatio.ts）。
          */}
          <Icon name="close" rawSize={getIconSize(12)} color={theme['c-font-label']} />
        </TouchableOpacity>
      ) : null}
    </View>
  )
})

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
