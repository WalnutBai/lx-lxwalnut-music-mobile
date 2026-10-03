import { memo } from 'react'
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { requireNativeComponent } from 'react-native'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'

/**
 * 液态玻璃包装组件（参数复刻 Halcyon / Kyant0 backdrop 1.0.6 的 LiquidGlass 配方）。
 *
 * Halcyon 源码依据（ui/components/GlassEffect.kt + GlassPill.kt + MiniPlayer.kt + Kyant Shaders.kt）：
 * - 折射本体 = blur(6dp) + lens(refractionHeight=24dp, refractionAmount=24dp)，色散关闭
 * - 表面染色 = 亮色 white@0.34 / 暗色 #111114@0.38（GlassPill lightLiquidAlpha/darkLiquidAlpha）
 * - 立体质感 = Highlight.Default（Kyant DefaultHighlightShaderString）：沿边缘 0.5dp 细描边，
 *   亮度 = |dot(边缘法线, 45°光向)|，对角两角最亮、直边次之（0.707）、另外两角最暗，
 *   白色 0.18（亮色）/0.10（暗色），在 AGSL 着色器内实现（原生层 highlightAlpha/highlightWidth）
 * - 外投影 = Shadow.Default（Kyant Shadow.kt）：黑，blur 24dp，offset (0, 24/6=4dp)，
 *   亮色 0.12 / 暗色 0.26（Halcyon bottomBarGlassShadowAlpha），着色器内画在玻璃矩形之外。
 *   因此原生气泡视图四边向外扩 MARGIN dp 留白（胶囊侧同时放开裁剪），玻璃矩形由
 *   edgeMargin uniform 内缩还原，几何与投影互不干扰
 *
 * 折射源由 LIQUID_GLASS_SOURCE_ID 标记（Home 根内容容器，与播放栏互为兄弟节点），
 * 原生层按 nativeID 全树查找后逐帧采样绘制。仅 Android 13+ 渲染，其余情况输出空视图。
 */

// 折射源挂载点：Home 根内容容器（src/screens/Home/index.tsx）
export const LIQUID_GLASS_SOURCE_ID = 'lx-liquid-glass-home-source'

// 玻璃矩形四周的投影留白（dp）：须 ≥ shadowBlur(24) + shadowOffsetY(4)
const SHADOW_MARGIN_DP = 28

/*
  折射预设（效果强度固定 1；refH=折射带高、refA=折射位移、blur=模糊半径，单位 dp）。

  模糊取值依据 Halcyon 源码（2026-10-03 核对）：
    ui/components/GlassEffect.kt:23-31 —— 分两档：纯模糊档 blur(blurRadius.dp)，
      液态档只给 blur(6f.dp) 配 lens(24.dp)
    ui/components/GlassPill.kt:24-25 —— 默认值 blurRadius 34dp、liquidBlurRadius 12dp
    ui/components/MiniPlayer.kt:143-144 —— 底栏实际传 blurRadius = 42dp

  白边根因：边缘折射带把播放栏两侧的浅色背景内容拉近玻璃内，refA（位移量）越大白边越宽。
  flat 的 refH=0 时着色器内部区域全部走直接采样分支（无折射），只有模糊生效
*/
const GLASS_STYLE_PRESETS = {
  halcyon: { refH: 24, refA: 24, blur: 6 }, // 标准折射（Halcyon 原配方，白边最明显）
  soft: { refH: 14, refA: 6, blur: 10 }, // 柔和折射（窄带小位移，白边极窄）
  flat: { refH: 0, refA: 0, blur: 12 }, // 纯净模糊（无折射纯毛玻璃，无白边）
} as const
export type GlassStyle = keyof typeof GLASS_STYLE_PRESETS
// 设置页的预设展示顺序
export const GLASS_STYLE_ORDER: GlassStyle[] = ['halcyon', 'soft', 'flat']

interface LiquidGlassNativeProps {
  // requireNativeComponent 的裸类型不合并 ViewProps，style 需显式声明
  style?: StyleProp<ViewStyle>
  sourceNativeId?: string
  cornerRadius?: number
  refractionHeight?: number
  refractionOffset?: number
  blurRadius?: number
  dispersion?: number
  tintAlpha?: number
  tintColor?: string
  glassAlpha?: number
  highlightAlpha?: number
  highlightWidth?: number
  shadowAlpha?: number
  shadowBlur?: number
  shadowOffsetY?: number
  edgeMargin?: number
}

// iOS 未实现原生视图，条件挂起避免注册报错
const LiquidGlassNative =
  Platform.OS === 'android'
    ? requireNativeComponent<LiquidGlassNativeProps>('LiquidGlassView')
    : null

// 液态玻璃依赖 AGSL RuntimeShader，仅 Android 13（API 33）及以上可用。
// 播放栏也要用这个判定：不支持的设备上不能把胶囊底色改成透明（否则玻璃不画、背景也跟着没了）
export const isLiquidGlassSupported = () =>
  Platform.OS === 'android' && Number(Platform.Version) >= 33

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

interface Props {
  /** 是否启用（设置开关关闭时输出 null，由调用方决定渲染与否） */
  enabled: boolean
  /** 玻璃圆角（dp），与宿主胶囊圆角保持一致 */
  radius: number
}

export default memo(({ enabled, radius }: Props) => {
  const theme = useTheme()
  // 存储值 0~100，消费时 /100（与 theme.picOpacity 等键同域）；只作用于玻璃本体（glassAlpha），
  // 与外投影完全解耦（投影深浅由阴影强度滑条独立控制）
  const glassOpacity = clamp((useSettingValue('player.liquidGlassOpacity') ?? 100) / 100, 0, 1)
  // 折射预设
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? 'halcyon'
  // 阴影强度 0~200，/100 后同时缩放投影浓度/大小/下移（100 = Halcyon Shadow.Default 原值）
  const shadowStrength = clamp((useSettingValue('player.liquidGlassShadow') ?? 100) / 100, 0, 2)

  if (!enabled || LiquidGlassNative == null || !isLiquidGlassSupported()) return null

  const isDark = theme.isDark
  // Halcyon bottomBarGlassContainerColor：亮 white@0.34 / 暗 #111114@0.38（固定，不可调）
  const tintAlpha = isDark ? 0.38 : 0.34
  // Highlight.Default 边缘光（Halcyon bottomBarGlassHighlightAlpha：亮 0.18 / 暗 0.10），
  // 描边带宽 0.5dp（Kyant Highlight 默认 width），实际发光在着色器内按边缘法线 × 45° 光向计算
  const highlightAlpha = isDark ? 0.1 : 0.18
  // Shadow.Default 外投影基准（Halcyon bottomBarGlassShadowAlpha：亮 0.12 / 暗 0.26），
  // 三个投影参数同时按阴影强度缩放（100 = Halcyon 原值）
  const preset = GLASS_STYLE_PRESETS[glassStyle] ?? GLASS_STYLE_PRESETS.halcyon

  return (
    <View
      // pointerEvents none：玻璃层不拦截播放栏的拖动/点击手势
      pointerEvents="none"
      // 不裁剪：原生气泡视图带投影留白溢出胶囊边界，胶囊侧需同时放开 overflow（见 index.tsx）。
      // 整体 opacity 不设在 View 上——那会把投影一起淡化，玻璃本体的不透明度走 glassAlpha 进着色器
      style={[StyleSheet.absoluteFill, styles.surface]}
    >
      <LiquidGlassNative
        // 视图四边向外扩留白，玻璃矩形由 edgeMargin 在着色器内还原
        style={[
          StyleSheet.absoluteFill,
          {
            left: -SHADOW_MARGIN_DP,
            top: -SHADOW_MARGIN_DP,
            right: -SHADOW_MARGIN_DP,
            bottom: -SHADOW_MARGIN_DP,
          },
        ]}
        sourceNativeId={LIQUID_GLASS_SOURCE_ID}
        cornerRadius={radius}
        // 折射预设参数（refractionHeight/offset/blur 为 dp，dispersion 为纯数值）
        refractionHeight={preset.refH}
        refractionOffset={preset.refA}
        blurRadius={preset.blur}
        dispersion={0}
        tintColor={isDark ? '#111114' : '#ffffff'}
        tintAlpha={tintAlpha}
        glassAlpha={glassOpacity}
        highlightAlpha={highlightAlpha}
        highlightWidth={0.5}
        shadowAlpha={(isDark ? 0.26 : 0.12) * shadowStrength}
        shadowBlur={24 * shadowStrength}
        shadowOffsetY={4 * shadowStrength}
        edgeMargin={SHADOW_MARGIN_DP}
      />
    </View>
  )
})

const styles = StyleSheet.create({
  surface: {
    overflow: 'visible',
  },
})
