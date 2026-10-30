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
// ⚠️ 这个字符串是**运行时契约**：所有折射源视图的 nativeID 都靠它匹配，改名 = 全部折射失效。
export const LIQUID_GLASS_SOURCE_ID = 'lx-liquid-glass-home-source'

/**
 * 播放详情（`PlayDetail`，RNN push 出来的独立 screen）的折射源挂载点。
 *
 * 为什么必须单独一个：`lookupSource()`（`LiquidGlassView.java:425-437`）是从**玻璃自己的
 * `getRootView()`** 往下找 nativeID。push 出来的 screen 若各自有独立 root，首页那枚常量在它的
 * 根树里根本不存在 ⇒ 玻璃静默掉进「只铺底色不采样」的兜底（`:342-355`），表现为「玻璃还在，
 * 但什么都不折射」。所以每个 push screen 的折射源要用自己的 id，由该 screen 的容器挂上。
 *
 * 用法：`<LiquidGlass enabled sourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID} … />`
 * ＋ 同一 screen 的内容容器加 `nativeID={PLAY_DETAIL_GLASS_SOURCE_ID}`（两者必须同根树）。
 */
export const PLAY_DETAIL_GLASS_SOURCE_ID = 'lx-liquid-glass-playdetail-source'

// 玻璃矩形四周的投影留白（dp）：须 ≥ shadowBlur(24) + shadowOffsetY(4)
const SHADOW_MARGIN_DP = 28

/*
  折射预设（2026-10-03 逆向 LE Music 1.3.9 的 LiquidGlassView JS 组件后按其实测配方对齐；
  refH=折射带高 dp、refA=折射位移 dp、blur=模糊半径 raw px（原生不换算、钳制 ≤50）、
  disp=色散强度纯数值）。

  LE 底栏真实传参（Hermes 字节码函数 #14078 逐条还原）：
    cornerRadius 40dp / refractionHeight 16*effect dp / refractionOffset 52*effect dp /
    blurRadius 8*effect px / dispersion 0.28*effect / tintAlpha 0.46(亮) 0.58(暗)
  即 LE 的「看不清」主要不是模糊（仅 8px），而是白雾 tint + 52dp 大位移折射 + 色散。
  effect 由其设置页 liquidGlassEffect 控制（钳制 0.25 起）；本表取 effect=1 档位值。
*/
const GLASS_STYLE_PRESETS = {
  halcyon: { refH: 16, refA: 52, blur: 8, disp: 0.28 }, // LE 原配方（大位移折射 + 色散 + 轻模糊）
  soft: { refH: 12, refA: 24, blur: 6, disp: 0.12 }, // 柔和折射（窄带小位移、弱色散）
  flat: { refH: 0, refA: 0, blur: 24, disp: 0 }, // 纯净模糊（无折射无色散，模糊压在 25px 可靠线内）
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
  /**
   * 是否画外投影。默认 true（单枚时的形态）。
   *
   * 两枚胶囊上下叠放（Dock 的迷你胶囊在上、导航胶囊在下）时，只保留**上**面那枚的投影，
   * 下面那枚传 false —— 判定依据在调用处写死（`DockHost.tsx` 导航胶囊那段注释），这里只记结论：
   * 每枚视图四边各外扩 `SHADOW_MARGIN_DP`(28dp)，而两枚只隔 `DOCK.rowGap`(4dp)；
   * 后画的**下**胶囊向上渗出 24dp 会直接压在上胶囊底边上（缝里发灰、边缘被抹脏），
   * 而上胶囊的渗出去向是向下、正好被下胶囊的玻璃层盖住。两个都留 = 缝里双层投影，
   * 两个都关 = Dock 失去接地阴影、浮不起来。
   * 换布局（三枚以上 / 只留一枚）时要重新判，别照抄这里的取舍。
   */
  shadowEnabled?: boolean
  /**
   * 折射源 nativeID。缺省用首页根内容容器 `LIQUID_GLASS_SOURCE_ID`。
   *
   * 别的挂载点（push 出来的 screen，如播放详情）必须传自己那枚常量 —— 原生是从
   * **玻璃自己的 root** 往下找的，跨 root 找不到就会静默退化成「只铺底色不采样」。
   */
  sourceNativeId?: string
  /**
   * 包装层样式透传（对齐 LE 的 `A14`：它的玻璃组件允许调用方传 style）。
   *
   * 只影响**包装层**（默认 `absoluteFill`）：传 `borderRadius` 等只改变裁形，
   * 玻璃矩形本身仍由 `edgeMargin` 在着色器内还原，不受这里影响。
   * ⚠️ 别在 style 里写 `opacity`：整层 opacity 会把投影一起淡化，
   * 玻璃本体的不透明度要走 `player.liquidGlassOpacity`（进着色器的 `glassAlpha`）。
   */
  style?: StyleProp<ViewStyle>
}

export default memo(({ enabled, radius, shadowEnabled = true, sourceNativeId = LIQUID_GLASS_SOURCE_ID, style }: Props) => {
  const theme = useTheme()
  // 存储值 0~100，消费时 /100（与 theme.picOpacity 等键同域）；只作用于玻璃本体（glassAlpha），
  // 与外投影完全解耦（投影深浅由阴影强度滑条独立控制）
  const glassOpacity = clamp((useSettingValue('player.liquidGlassOpacity') ?? 100) / 100, 0, 1)
  // 折射预设
  const glassStyle = useSettingValue('player.liquidGlassStyle') ?? 'halcyon'
  // 阴影强度 0~200，/100 后同时缩放投影浓度/大小/下移（100 = Halcyon Shadow.Default 原值）
  const shadowStrength = clamp((useSettingValue('player.liquidGlassShadow') ?? 100) / 100, 0, 2)
  // LE `common.liquidGlassEffect` 同义（le_decomp.js:479417-479424，钳 0.25~2）：
  // 连续缩放预设的 折射带高 / 位移 / 模糊 / 色散 四项，而不是只切换三档预设
  const glassEffect = clamp((useSettingValue('player.liquidGlassEffect') ?? 100) / 100, 0.25, 2)
  // LE `common.liquidGlassTintOpacity` 同义（le_decomp.js:479454，钳 0~1.5）：
  // 乘在 0.46(亮)/0.58(暗) 的底色基线上
  const tintOpacity = clamp((useSettingValue('player.liquidGlassTintOpacity') ?? 100) / 100, 0, 1.5)

  if (!enabled || LiquidGlassNative == null || !isLiquidGlassSupported()) return null

  const isDark = theme.isDark
  // LE 实测 tintAlpha：亮 0.46 / 暗 0.58（tint 色 亮白/暗黑，「看不清」主要靠这层白雾/黑雾）
  const tintAlpha = (isDark ? 0.58 : 0.46) * tintOpacity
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
      // 整体 opacity 不设在 View 上——那会把投影一起淡化，玻璃本体的不透明度走 glassAlpha 进着色器。
      // 调用方 `style` 并到最后：只影响包装层裁形，不改变玻璃矩形的几何。
      style={[StyleSheet.absoluteFill, styles.surface, style]}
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
        sourceNativeId={sourceNativeId}
        cornerRadius={radius}
        // 折射预设参数（refractionHeight/offset 为 dp，blurRadius 为 raw px，dispersion 为纯数值）
        refractionHeight={preset.refH * glassEffect}
        refractionOffset={preset.refA * glassEffect}
        blurRadius={preset.blur * glassEffect}
        dispersion={preset.disp * glassEffect}
        tintColor={isDark ? '#111114' : '#ffffff'}
        tintAlpha={tintAlpha}
        glassAlpha={glassOpacity}
        highlightAlpha={highlightAlpha}
        highlightWidth={0.5}
        shadowAlpha={shadowEnabled ? (isDark ? 0.26 : 0.12) * shadowStrength : 0}
        shadowBlur={shadowEnabled ? 24 * shadowStrength : 0}
        shadowOffsetY={shadowEnabled ? 4 * shadowStrength : 0}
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
