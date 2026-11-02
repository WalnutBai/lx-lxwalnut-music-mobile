import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useSurface } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'

interface Props {
  children: ReactNode
  style?: StyleProp<ViewStyle>
  contentStyle?: StyleProp<ViewStyle>
}

export default ({ children, style, contentStyle }: Props) => {
  /*
    ⚠️ 2026-11-03 用户：「编辑主题里的参数和别处对不上，只有侧栏是对的」。
    原来这里是把 `c-main-background` 按 45% 压成半透明 —— 你这套主题的它是 `#0000001F`，
    解析后变成 **45% 黑**，于是设置页每一张卡片都是一块 45% 黑的板，
    整页比侧栏（玻璃 40% + 壁纸 83%）暗一大截。
    改成和侧栏卡片、播放列表、下载卡片同一个 `useSurface()`：
    有壁纸时是玻璃纱，纯色主题时是主题实色面。
  */
  const surface = useSurface()

  return (
    <View style={[styles.container, style]}>
      <View
        style={[styles.content, { backgroundColor: surface.surface }, contentStyle]}
      >
        {children}
      </View>
    </View>
  )
}

const styles = createStyle({
  container: { marginBottom: scaleSizeH(12) },
  content: {
    borderRadius: scaleSizeH(16),
    paddingHorizontal: scaleSizeH(12),
    paddingVertical: scaleSizeH(14),
    shadowColor: 'rgba(0, 0, 0, 0.15)',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    overflow: 'hidden',
  },
})
