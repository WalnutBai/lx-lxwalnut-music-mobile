import { memo } from 'react'
import { StyleSheet, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface DetailBackButtonProps {
  onPress: () => void
  /** 是否使用实心面板底（默认 true）。透明样式用于压在封面图上的场景 */
  filled?: boolean
  size?: number
}

/**
 * 详情类页面唯一的圆形返回键。
 *
 * ⚠️ 2026-11-10 抽出来的原因：项目里有 20+ 个页面各自写了一份「圆钮 + chevron-left」，
 * 尺寸（30/32/34/36）、底色（`c-surface` / `surface.surface` / 透明）、描边各不相同，
 * 同一个 App 里看着像三套设计。
 *
 * 统一规格：34×34、圆角全圆、hairline 描边、底色 `surface.surface`、图标 `c-font` 18px。
 * `DetailTopBar` 内部也用它，因此详情页顶部条和独立页的返回键是**同一个实现**。
 */
export default memo(({ onPress, filled = true, size = 34 }: DetailBackButtonProps) => {
  const theme = useTheme()
  const surface = useSurface()

  return (
    <TouchableOpacity
      activeOpacity={0.6}
      onPress={onPress}
      accessibilityRole="button"
      style={[
        styles.btn,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: filled ? surface.surface : 'transparent',
          borderColor: filled ? surface.border : 'transparent',
        },
      ]}
    >
      <Icon name="chevron-left" size={18} color={theme['c-font']} />
    </TouchableOpacity>
  )
})

const styles = createStyle({
  btn: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
