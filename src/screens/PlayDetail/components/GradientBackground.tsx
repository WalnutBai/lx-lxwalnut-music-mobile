import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Animated, Easing, Image, Platform, StyleSheet, View } from 'react-native'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import BlurBackdropView from '@/components/BlurBackdropView'
import {
  registerGaussianLayer,
  unregisterGaussianLayer,
} from '@/utils/webPlayerLog'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import useCoverPalette from '@/utils/hooks/useCoverPalette'
import {
  clamp,
  hslToRgb,
  luminance,
  parseColor,
  rgbToHsl,
  toCssRgb,
  toHex,
} from '@/utils/color'
import {
  collapseTuneIntoEndColor,
  deriveTunePalette,
  EMPTY_PALETTE,
  resolveTuneColor,
  stopBaseColor,
  type BgTuneParams,
} from '@/core/bgTune'
import { NOISE_TEXTURE_URI } from '@/utils/noiseTexture'
// 原生模糊状态（topBlurStateChange）的唯一 JS 消费端。此前这里是空函数，等于原生每帧广播、JS 全丢
// —— M3（freezeBlur 是否真在复用帧）/ M7（关闭态切歌是否重算）唯一的判读通道就断在这一行。
// 探针内部自己判 `__DEV__`，生产构建传 undefined 不给原生挂监听。
import { blurStateProbe } from '@/utils/drawerPerfProbe'
import { useBgTunePreview } from '@/core/bgTuneDebug'

interface LayerItem {
  id: number
  pic: string
}

/** 模糊层之上、渐变之下的一个全屏叠加层 */
interface OverlayLayer {
  /** 叠加色（已解析成 css 色） */
  color: string
  /** 叠加不透明度 0–1 */
  alpha: number
  /** 稳定 key（同色多层时不能重复） */
  key: string
}

/** 稳定的空数组引用 —— 直接写 `[]` 每次渲染都是新引用，会击穿 Layer 的 memo */
const EMPTY_OVERLAYS: readonly OverlayLayer[] = []

/**
 * 为每个 SVG 实例生成不会互相污染的渐变 ID。
 *
 * Android 的 react-native-svg 会缓存渐变节点；如果多个背景实例都使用
 * `pd-gradient-0` 这类固定前缀，换歌时可能出现日志已经变色、屏幕仍复用旧 shader。
 * 实例名 + 颜色/透明度/位置共同参与 hash，并且调用方还会把 ID 作为 React key，
 * 让原生节点在视觉参数变化时真正重建。
 */
const makeGradientId = (instanceId: string, source: string) => {
  let hash = 2166136261
  const input = `${instanceId}|${source}`
  for (let index = 0; index < input.length; index++) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  const safeInstanceId = instanceId.replace(/[^a-zA-Z0-9_-]/g, '_') || 'background'
  return `pd-gradient-${safeInstanceId}-${(hash >>> 0).toString(36)}`
}

/** 逐档诊断项（渲染侧与设置侧共用） */
export interface GradientCheckStop {
  /** 该档在 0~1 里的位置（渐变 stop 是「档位」不是「区域」） */
  pos: number
  color: string
  alpha: number
  /**
   * **配置档专用**：这一档里若写的是 token（`raw` / `auto` / `shield` / `bg`），
   * 或者写了字面色但被「封面主色」按封面色相重染过，实际渲染出来的颜色会与配置里写的字符串不同。
   * 这里带上解析结果，日志才能直接回答「配置里写 raw、屏幕上到底是什么颜色」。
   */
  resolved?: string | null
}

/**
 * 逐档打印成 `2档(0.22~0.45) #C9C2D1@0.5`。
 *
 * 用「第 N 档 + 区间」表达而不是百分比：渐变 stop 是档位，相邻档位之间由系统插值，
 * 用户要核对的是「哪一档是什么颜色、透明度多少」，不是「某一点是什么颜色」。
 */
export const formatGradientStops = (stops: readonly GradientCheckStop[]): string => {
  if (!stops.length) return '[]'
  return stops
    .map((stop, index) => {
      const from = stop.pos
      const to = index + 1 < stops.length ? stops[index + 1].pos : 1
      const color = stop.resolved && stop.resolved !== stop.color ? `${stop.color}→${stop.resolved}` : stop.color
      return `${index + 1}档(${from}~${to}) ${color}@${stop.alpha}`
    })
    .join(' | ')
}

/**
 * 封面默认几何（非参数调试档用）。
 *
 * 与参考的差别是刻意的历史值：我们放大得更多（1.35 vs 参考 1.16）且额外上移 24px。
 * 参数调试档会用 `bgTune.imageScale` / `imageOffsetY` 覆盖这两个值。
 */
const DEFAULT_IMAGE_SCALE = 1.35
const DEFAULT_IMAGE_OFFSET_Y = -24

/**
 * 「非真高斯」档（radial 蒙版那条路）的背景图层数上限 —— 保留原有的 3 层交叉淡入。
 */
const MAX_BACKGROUND_LAYERS = 3

/**
 * 真高斯档的模糊层数 —— 固定为 1。
 *
 * 对齐参考实现的 `shouldUseSingleTrueBlurLayer`：每多一层就是一份**全屏**真高斯
 * （API 21–30 上更是 RenderScript + 软件画布栅格化），切歌瞬间 3 层并发在低端机上会掉帧；
 * 而且两张半透明模糊图叠在一起本身就是「双重曝光」，观感发浑。
 *
 * ⚠️ 收敛到 1 层后，交叉淡入**不能**再靠「新旧两个图层互相淡入淡出」——
 * 旧图层被卸载时新图往往还没解码完，中间会闪一下底色（`MAX_BACKGROUND_LAYERS = 1`
 * 时旧层会立刻被丢掉，正是这个情形）。改由 `fadeDuration` 承担：同一个 ImageView
 * 换 source 时由 Fresco 交叉淡入，模糊层看到的始终是同一张、持续变化的图。
 */
const TRUE_GAUSSIAN_LAYERS = 1

/** 真高斯单层的交叉淡入时长（ms），与原先图层淡入的 350ms 对齐。 */
const TRUE_GAUSSIAN_FADE_MS = 350

/**
 * 真高斯模糊的半径下限（dp）。
 *
 * 参考实现（`@react-native-community/blur` → Dimezis BlurView）的有效半径
 * = JS 半径 × 降采样系数(6) —— 它的 `defaultRadius` 是 10、`DEFAULT_SCALE_FACTOR` 是 6，
 * 所以开箱有效半径约 60px（@3x 即 20dp）。
 *
 * 我们这边原来是直接把半径加在视图原始像素上，下限只有 6dp(≈18px)，约为参考实现的三分之一，
 * 再被蒙版一压就基本看不出模糊了。这里抬到 16dp(≈48px)，与参考实现的 20dp 对齐。
 */
const GAUSSIAN_MIN_BLUR = 16

/**
 * 「背景模糊」滑块(0–10) → 真高斯半径(dp) 的放大系数。
 * 滑块上限 10 乘该系数后是 40dp(≈120px)，与参考实现的有效量级对齐；
 * 滑块 0–3 会被 GAUSSIAN_MIN_BLUR 兜住（该档位本身就是「真高斯模糊」模式，不做成不模糊）。
 */
const GAUSSIAN_BLUR_GAIN = 4

/**
 * 「加强模糊」蒙版预设（`playDetail.bgMaskStyle` = 'blur' / 'tintBlur'）的下限与增益。
 *
 * 原始档是 16dp / ×4（滑块 0–10 → 16–40dp），这里抬到 28dp / ×7（→ 28–70dp）。
 * 用户反馈参考实现的模糊「明显更强」，而这一项与蒙版完全解耦 —— 只改模糊强度，不动任何一档。
 */
const GAUSSIAN_MIN_BLUR_STRONG = 28
const GAUSSIAN_BLUR_GAIN_STRONG = 7

/**
 * 原生模糊的降采样系数 N。
 *
 * 取值对齐参考实现的**真实**系数：Dimezis BlurView 的 `BlurController.DEFAULT_SCALE_FACTOR = 6f`
 * （RN 壳里那个 `defaultSampling = 10` 是空实现，不生效）。
 *
 * 原生侧把内容按 1/N 画进小 RenderNode、半径同步除以 N，再放大 N 倍回绘，
 * 所以**有效半径不变**，仍是 effectiveBlur —— 这里的 N 只影响模糊质量与开销，
 * 不参与「模糊强弱」的调参；要调强弱请改 GAUSSIAN_MIN_BLUR / GAUSSIAN_BLUR_GAIN。
 */
const GAUSSIAN_DOWNSAMPLE_FACTOR = 6

/**
 * 真高斯档的「柔化叠加层」不透明度 —— 对齐参考实现的 `nativeBlurSoftOverlay`。
 *
 * 模糊层本身的对比度偏高：封面被放大 1.35 倍再糊开，高光与暗部一起被摊平但幅度仍在，
 * 直接看会觉得「脏、闷」。参考实现的做法是在模糊之上压一层**低不透明度的柔化叠加**
 * （而不是靠渐变蒙版用高不透明度去压暗），把动态范围收窄，观感才接近磨砂玻璃。
 *
 * 叠加色取主题的 `c-content-background`（浅色主题接近白、深色主题接近黑），
 * 于是两种主题下都是「双向收窄对比度」，不会单方向压暗。
 *
 * ⚠️ 它与下面 GAUSSIAN_STOPS_* 的**顶部两档**是联动的：柔化层把顶部整体提亮之后，
 * 蒙版顶部就不再需要那么高的不透明度（原先的 0.45/0.62 正是「顶部偏暗」的来源）。
 * 要调「顶部明暗」优先动这里的 alpha 与那两个档位，别动下面三档
 * （它们的职责是把渐变收敛到页面底色、盖住图层裁断边缘）。
 */
const GAUSSIAN_SOFT_OVERLAY_ALPHA = 0.16

/**
 * 浅色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档。
 *
 * 顶部两档的调整轨迹：0.72 / 0.8（原值，把模糊压掉 72%~80%，是「看不出模糊」的主因）
 * → 0.45 / 0.62（放宽，但暴露出「顶部偏暗」）→ **0.32 / 0.50**（本轮）。
 * 最后一次下调是因为新增了 GAUSSIAN_SOFT_OVERLAY_ALPHA 那层柔化叠加：
 * 「提亮 + 收对比」的职责交给它之后，蒙版顶部只需要负责「色调」，
 * 不再需要兼职「压暗」。下面三档（0.92/0.97/0.99）保持不动 ——
 * 它们负责把渐变收敛到页面底色、盖住图层裁断边缘，不属于「压模糊 / 压暗」的部分。
 *
 * ⚠️ 2026-09-18 曾按参考实现的 alpha 曲线把这五档改成 0.05/0.12/0.34/0.62/1，
 * 结果观感变差（中段透出模糊封面的深色斑块、底部冲白后死平），已回退到本组值。
 * 参考在 Android 上恒定走的是 Skia 那条 **7 层合成**路径（`shouldUseSkiaBackground()`
 * 的本体就是 `return Platform.OS === "android"`），而不是「单层渐变」——
 * 只搬它的 alpha 曲线等于只搬了死代码里的数字。结论与参数见
 * `doc/播放详情偏亮根因_参考渐变蒙版逆向.md` 的「第十四轮更正」。
 */
const GAUSSIAN_STOPS_LIGHT: readonly (readonly [string, number])[] = [
  ['#B7B0C1', 0.32],
  ['#C9C2D1', 0.50],
  ['#E1DDE6', 0.92],
  ['#F1EFF3', 0.97],
  ['#FAF9FB', 0.99],
]

/** 深色主题下的垂直蒙版：`[颜色, 不透明度]`，自上而下 5 档（档位含义同浅色，见上） */
const GAUSSIAN_STOPS_DARK: readonly (readonly [string, number])[] = [
  ['#45414D', 0.32],
  ['#615A68', 0.50],
  ['#88818E', 0.92],
  ['#B4AEB8', 0.97],
  ['#D5D1D8', 0.99],
]

const GAUSSIAN_STOP_OFFSETS = [0, 0.22, 0.45, 0.7, 1] as const

/**
 * 当传入 endColor（半屏渐变接入页面背景色的场景）时使用的偏移分布。
 * 比默认分布收敛得更早：到 0.66 就已经是终点色，之后直到容器底边
 * 都是完全不透明的页面背景色。
 * 这样容器里的模糊图层（封面图）不管在哪个高度被裁断，它的边缘都会被
 * 这一层纯色盖死 —— 不会再出现「封面底边变成一条可见直线」的硬边。
 */
const GAUSSIAN_STOP_OFFSETS_WITH_END = [0, 0.14, 0.3, 0.5, 0.66, 1] as const

/*
  颜色原语（parseColor / toCssRgb / toHex / clamp / luminance / rgbToHsl / hslToRgb / mixRgb）
  已统一抽到 `@/utils/color`，这里只保留本文件专用的派生逻辑。

  抽出去的起因：这些公式在「参考蒙版」和「参数调试（core/bgTune.ts）」两边都要用，
  各写一份迟早会漂移 —— 2026-09-18 手抄公式已经因此错读过一次。
*/

/**
 * 「封面主色」蒙版预设的整体压暗系数 —— 只作用在 HSL 明度上。
 *
 * 取 0.82 是让底部那两档从「近白」(L≈0.98) 落到 L≈0.80：与参考实现「明显偏暗」的观感对齐，
 * 同时仍在浅色主题的安全区内（播放详情页的文字色是主题固定的深色，背景明度过低会读不出来）。
 */
const TINT_LIGHTNESS_FACTOR = 0.82
/** 着色饱和度上限 —— 防止高饱和封面把整块背景染得刺眼 */
const TINT_SATURATION_MAX = 0.3
/** 着色饱和度下限 —— 封面主色接近灰时也留一点色彩倾向，避免和「原始」完全看不出区别 */
const TINT_SATURATION_MIN = 0.06
/** 明度兜底区间 —— 封面主色过暗 / 过亮时不至于把背景推到极端 */
const TINT_LIGHTNESS_MIN = 0.06
const TINT_LIGHTNESS_MAX = 0.94

/**
 * 把原始五档色板按**封面主色的色相/饱和度**重新着色，并整体压暗一档。
 *
 * ⚠️ **只动颜色**：返回数组每一项的 `[1]`（不透明度）与入参逐项相同，调用方的 offsets 也不变。
 * 这是刻意的单变量约束 —— 2026-09-18 前两轮同时改 alpha、层数、几何、模糊，观感变差时无法归因，
 * 两次都被判不如原始版本（见 doc/播放详情偏亮根因_参考渐变蒙版逆向.md 的「第十四轮更正」）。
 *
 * @param coverHex 封面主色（`useCoverPalette` 的返回值）
 * @param isLightTheme 是否为浅色主题
 * @returns 取不到主色时返回 null，让调用方回落到原始色板
 */
export const buildTintStops = (
  coverHex: string | undefined,
  isLightTheme: boolean,
  base: readonly (readonly [string, number])[]
): readonly (readonly [string, number])[] | null => {
  if (!coverHex) return null
  const palette = deriveTunePalette(coverHex, isLightTheme)
  if (!palette.raw) return null
  const { h, s } = rgbToHsl(palette.raw)
  const tintS = clamp(s, TINT_SATURATION_MIN, TINT_SATURATION_MAX)
  return base.map(([color, opacity]) => {
    const key = color.trim().toLowerCase()
    // 参数调试与「封面主色」并存时，raw/auto 仍保留各自的动态语义。
    if (key === 'raw') return [toCssRgb(palette.raw!), opacity] as const
    if (key === 'auto') {
      return [toCssRgb(palette.canvas ?? palette.raw!), opacity] as const
    }
    if (key === 'shield') {
      return [toCssRgb(palette.shield ?? palette.raw!), opacity] as const
    }
    // 字面颜色只借用自己的明度作为调节轨迹，色相/饱和度改由当前封面决定。
    const { l } = rgbToHsl(parseColor(color))
    const tinted = hslToRgb(
      h,
      tintS,
      clamp(l * TINT_LIGHTNESS_FACTOR, TINT_LIGHTNESS_MIN, TINT_LIGHTNESS_MAX)
    )
    return [toHex(tinted), opacity] as const
  })
}

/* ============================================================================
 * 「参考蒙版」预设（`playDetail.bgMaskStyle` = 'reference' / 'referenceBlur'）
 *
 * 数值全部来自对参考 APK 的 `createSurfaceScheme(seed, variant)` **非 lyric 分支**逐行重读
 * （第十六轮，见 `doc/播放详情偏亮根因_参考渐变蒙版逆向.md` 的「3′」节，该节是唯一可信的数值表）。
 *
 * 参考在 Android 上恒定走 Skia 那条 7 层合成路径，它的蒙版是**一条竖向渐变**：
 *
 *   ⑤ 主渐变 `gradientColors`      @ [0, 0.34, 0.78, 1]
 *        [ rawColor@(r12×0.22), rawColor@r12, canvasColor@0.42, canvasColor@1 ]
 *
 * ⚠️ 原本还有一条 ⑥ 内容护盾（`contentShieldColors` @ [0, 0.22, 0.54, 0.82, 1]），
 * 用户要求整层删除（2026-09-19），这里不再计算。
 *
 * 与我们原来那套的关键差别有两条，**都不在「alpha 曲线」上**：
 *
 * 1. **颜色随封面走**：`canvasColor ≈ 封面主色`（只混入 6%~34% 的灰绿中和色 `#cadbd6`），
 *    而不是我们那套固定的「浅紫灰 → 近白」。我们底部 `#FAF9FB`（明度 250）注定「冲白」，
 *    参考底部是封面主色本身 —— 这才是「他偏暗、我们偏亮」的另一半来源。
 * 2. **中段极薄、陡升发生在 78% 之后**：34% 处 alpha 只有 0.34、78% 处 0.42，到 100% 才 1.0。
 *    我们那套在 45% 处已经 0.92 —— 陡升提前了整整 25% 屏高，把中段的封面暗部全盖成了浅灰白。
 *
 * ⚠️ 本轮**只换蒙版**：模糊强度、柔化叠加层、封面缩放 / 位移、`washColor` 全部保持原样，
 * 这样「参考蒙版」与「原始」可以逐项对比归因；一次改太多正是前两轮被否的原因。
 * ========================================================================== */

/**
 * ⚠️ 颜色派生（`canvasColor = mix(rawColor, 中和色, f)` / `shield`）**已经搬到
 * `core/bgTune.ts` 的 `deriveTunePalette()`**，本文件不再自己算 ——
 * 「参考蒙版」和「参数调试」必须是同一套口径，各写一份迟早漂移。
 *
 * 这里只保留「参考档」专用的基准值与位置数组。
 */

/** 主渐变基准 `r12`（浅 0.34 / 深 0.24）。原 ⑥ 内容护盾的 `r11` 已随整层删除移走。 */
const REF_MAIN_BASE_LIGHT = 0.34
const REF_MAIN_BASE_DARK = 0.24

/** 主渐变里「canvasColor 那一档」的不透明度（非 lyric 固定 0.42） */
const REF_CANVAS_STOP_ALPHA = 0.42
/** 主渐变第一档 = r12 × 0.22 */
const REF_MAIN_HEAD_FACTOR = 0.22

/** 位置数组 —— 直接从 bundle 的 array buffer 段读出（arrayBuffer+57306），不是推算 */
const REF_MAIN_OFFSETS = [0, 0.34, 0.78, 1] as const

interface ReferenceMaskScheme {
  /** ⑤ 主渐变：`rawColor → canvasColor`，配 REF_MAIN_OFFSETS */
  main: readonly (readonly [string, number])[]
}

/**
 * 按参考的 `createPaletteSeed` + `createSurfaceScheme` 口径算出主渐变蒙版。
 *
 * @param coverHex 封面主色（`useCoverPalette` 的返回值，等价于参考的 `rawColor`）
 * @param isLightTheme 走浅色还是深色那套系数
 * @returns 取不到封面色时返回 null，让调用方回落原始色板（与 `buildTintStops` 同一约定）
 */
const buildReferenceMask = (
  coverHex: string | undefined,
  isLightTheme: boolean
): ReferenceMaskScheme | null => {
  // 调色板派生统一走 core/bgTune.ts（与「参数调试」同一套口径）
  const palette = deriveTunePalette(coverHex, isLightTheme)
  if (!palette.canvas || !palette.raw) return null

  const canvasCss = toCssRgb(palette.canvas)
  const rawCss = toCssRgb(palette.raw)

  const mainBase = isLightTheme ? REF_MAIN_BASE_LIGHT : REF_MAIN_BASE_DARK

  return {
    main: [
      [rawCss, mainBase * REF_MAIN_HEAD_FACTOR],
      [rawCss, mainBase],
      [canvasCss, REF_CANVAS_STOP_ALPHA],
      [canvasCss, 1],
    ] as const,
  }
}

/* ============================================================================
 * 色板「换内容」的交叉淡出（换歌 / 异步取色完成）
 * ========================================================================== */

/**
 * 色板内容更新时的交叉淡出时长。
 *
 * 与真高斯档封面图的 Fresco 交叉淡入（{@link TRUE_GAUSSIAN_FADE_MS} = 350ms）同量级，
 * 让「蒙版换色」和「封面换图」同时收尾 —— 否则会出现「图已经换完了、色还停在上一首」的错位感。
 */
const STOPS_CROSSFADE_MS = 360

/**
 * 两份色板是否逐档等价（颜色 + 不透明度）。
 *
 * 用内容比较而不是引用比较：上游 `tuneTintStops` 这类 useMemo 的依赖里混着 `coverColor`，
 * 取色回来的值与当前值相同时照样会产出**新数组** —— 按引用比较会白白触发一次交叉淡出
 * （表现为背景莫名闪一下）。
 */
const sameStops = (
  a: readonly (readonly [string, number])[] | null | undefined,
  b: readonly (readonly [string, number])[] | null | undefined
) => {
  if (a === b) return true
  if (!a || !b || a.length !== b.length) return false
  for (let index = 0; index < a.length; index++) {
    if (a[index][0] !== b[index][0] || a[index][1] !== b[index][1]) return false
  }
  return true
}

/**
 * 给一份色板挂上「上一版」与它的淡出进度。
 *
 * ⚠️ 为什么需要它：渐变 SVG 的 id 参与色板 hash、而 id 又被当作 React key（见
 * {@link makeGradientId}）—— 色板一变整棵 `<Svg>` 就被卸载重建，新节点要一两帧才完成
 * 原生绘制，**中间那几帧没有蒙版**，露出的是没被压暗的模糊封面，就是换歌时那一「闪」。
 * 这里把旧色板留在新色板**之上**淡出：全程至少有一层完整蒙版在场，不存在空蒙版帧。
 *
 * @param stops 当前色板（null = 这一层根本不渲染）
 * @returns `previous` 上一版色板（渲染在新层之上，不透明度用 `reverse`）；
 *          `reverse` = 1 → 0 的淡出进度（1 = 旧层已退出）
 */
const useStopsCrossfade = (stops: readonly (readonly [string, number])[] | null | undefined) => {
  const [previous, setPrevious] = useState<readonly (readonly [string, number])[] | null>(null)
  const lastRef = useRef(stops)
  const fade = useRef(new Animated.Value(1)).current
  const reverse = useMemo(
    () => fade.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
    [fade]
  )

  useEffect(() => {
    const last = lastRef.current
    lastRef.current = stops
    /*
      只在「两份都有内容、且内容真的不同」时做交叉：
      - 内容相同（只是引用新）→ 不动，避免白闪；
      - 首帧 / 从无到有 / 从有到无 → 这一层本来就要出现或消失，交给层级自己的
        不透明度去处理。硬拿一个空色板当旧层，反而会先把画面退成「没有蒙版」。
    */
    if (sameStops(last, stops) || !last || !stops) {
      if (!stops) {
        // 这一层整个退出：把淡出进度归位并丢掉旧色板，避免残留一层不可见节点
        fade.setValue(1)
        setPrevious((current) => (current ? null : current))
      }
      return
    }
    setPrevious(last)
    fade.setValue(0)
    const animation = Animated.timing(fade, {
      toValue: 1,
      duration: STOPS_CROSSFADE_MS,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    })
    animation.start(({ finished }) => {
      if (finished) setPrevious(null)
    })
    return () => animation.stop()
  }, [stops, fade])

  return { previous, reverse }
}

const Layer = memo(
  ({ instanceId, item, blur, washColor, washStops, trueGaussian, instant, overlays, textureAlpha, imageScale, imageOffsetY, downsampleFactor, forceRenderScript, freezeBlur, gaussianStops, gaussianOffsets, fadeStops, fadeProgress, rectWidth, rectHeight, onShown, onFailed }: {
    /** 背景实例标识，避免播放详情与弹窗共用 SVG 渐变 ID */
    instanceId: string
    item: LayerItem
    blur: number
    washColor: string
    washStops: [number, number, number]
    trueGaussian: boolean
    /**
     * 立即呈现：图层初始不透明度直接给 1，不做淡入。
     * 歌手详情页这类「进入页面时背景就该已经就位」的场景开启，
     * 图片一解码完成即绘制，不必等 JS 动画回调，避免先看到纯色头部再看到背景突然淡入。
     */
    instant: boolean
    /**
     * 模糊层之上、渐变之下的**全屏叠加层**（按数组顺序自下而上叠）。
     *
     * 两个用途：
     * - 「原始 / 参考蒙版」档：只放一层柔化叠加（主题 `c-content-background` @0.16）；
     * - 「参数调试」档：放参考的第 ③ 层染色（`imageTintColor`）与第 ④ 层环境色
     *   （`ambientOverlayColor`），此时**不放**柔化层（参考在 Android 走的 Skia 路径没有它）。
     *
     * 传空数组表示不渲染。数组必须是引用稳定的（调用方用 useMemo 包），否则会击穿 Layer 的 memo。
     */
    overlays: readonly OverlayLayer[]
    /**
     * 模糊层自身的整体不透明度 —— 对应参考的 `textureOpacity`
     * （模糊封面只以 36% 压在不透明底色上）。默认 1。
     */
    textureAlpha: number
    /** 封面缩放倍数 */
    imageScale: number
    /** 封面 Y 位移（px） */
    imageOffsetY: number
    /** 原生降采样系数（1 = 关闭降采样） */
    downsampleFactor: number
    /** 强制使用 RenderScript 路径（软件降级） */
    forceRenderScript: boolean
    /**
     * 冻结模糊重算（透传给原生 `BlurBackdropView.freezeBlur`）。
     * 只在「本层尺寸/半径不变、只是上层在平移」时开：那段时间原生复用上一帧已糊好的结果，
     * 不重录子树、不重跑高斯。开关时机由拥有动画的那一方决定（抽屉开合 → DrawerNav）。
     */
    freezeBlur: boolean
    /** 真高斯档位的垂直蒙版（来自 GAUSSIAN_STOPS_* 模块级常量，引用稳定，不会击穿 memo） */
    gaussianStops: readonly (readonly [string, number])[]
    /** 与 gaussianStops 对应的偏移数组 */
    gaussianOffsets: readonly number[]
    /**
     * 过渡层（歌词页「封面主色」蒙版）的色板 —— 压在 `gaussianStops` 那层之上，只动不透明度。
     *
     * ⚠️ 必须独立成层：基础层的渐变 id 依赖色板，而 id 又是 React key，色板一变整棵 `<Svg>`
     * 就被卸载重建、中间至少一帧没有蒙版（切歌词页时的「闪」就是这个）。这一层的色板在过渡
     * 期间保持不变，于是全程零重建。偏移复用 `gaussianOffsets`（两层档位数一致）。
     *
     * 不传 = 不渲染该层（非播放详情页的实例都不传）。
     */
    fadeStops?: readonly (readonly [string, number])[] | null
    /** 过渡层的不透明度（0 = 只见基础层）。跟手更新只改原生属性，不触发 React 渲染 */
    fadeProgress?: Animated.Value
    /** 渐变遮罩尺寸：必须传具体数值，不能用百分比，见下方 Rect 注释 */
    rectWidth: number | string
    rectHeight: number | string
    onShown: (id: number) => void
    onFailed: (id: number) => void
  }) => {
    const opacity = useRef(new Animated.Value(instant ? 1 : 0)).current
    /*
      react-native-svg 的 Android 原生节点会按 id 缓存渐变。只更新 Stop 的颜色时，
      JS 日志会显示 effectiveMainGradient 已变，但同一个 id 可能仍然复用上一张渐变的
      native shader，表现为「日志正常、组件颜色不变」。颜色/透明度/位置变化时生成新 id，
      并让整个 Svg 通过 key 重建，确保换歌和异步取色都会真正重绘。
    */
    const gradientId = useMemo(() => {
      const source = trueGaussian
        ? gaussianStops
          .map(([color, stopOpacity], index) => `${color}|${stopOpacity}|${gaussianOffsets[index]}`)
          .join(';')
        : `${washColor}|${washStops.join('|')}`
      return makeGradientId(`${instanceId}-${item.id}`, source)
    }, [gaussianOffsets, gaussianStops, instanceId, item.id, trueGaussian, washColor, washStops])
    /*
      两个蒙版色板各自挂一份「上一版」，换歌 / 异步取色完成时做交叉淡出。

      ⚠️ 为什么是「要退场的那一层在上、保持不变的那一层在下」，而不是两层互相反向淡入淡出：
      蒙版本身是半透明色板，两层反向时中间几档会**同时半透明**——上层 (1-p)·a、下层 p·a，
      合成后的总不透明度低于单层，底部（a = 0.95）在过渡中点会多透出约 20% 的背景，
      用户看到的就是「颜色突然变浅/变亮一下」。改成「下面那层始终满不透明、上面那层淡出」后，
      任何时刻下层的权重都是完整的，合成结果只会「多一层色」、不会「少一层色」，
      而两个端点（0 / 1）又各自退化成单层。
      这也是「从歌词页回主屏比切过去时差」的直接原因 —— 那个方向原来正是下层在淡入。
    */
    const tintCrossfade = useStopsCrossfade(trueGaussian ? (fadeStops ?? null) : null)
    const baseCrossfade = useStopsCrossfade(trueGaussian ? gaussianStops : null)
    /*
      过渡层（歌词页「封面主色」）自身的不透明度。

      只认「有没有翻过页」这一件事，所以进度一离开 0 就整体点亮（0.02~0.04 那段快速上升）——
      绝不能让它在 0~1 之间线性淡入，那又退回了上面说的「下层不满」偏透问题。
      停在 0 时给 0，是为了让播放主页（常态）不多画一层全屏 Svg。
    */
    const tintLayerOpacity = useMemo(
      () =>
        fadeProgress
          ? fadeProgress.interpolate({
              inputRange: [0, 0.02, 0.04, 1],
              outputRange: [0, 0, 1, 1],
              // 钳制外推：进度理论上恒在 [0,1]，但滚动回调偶发的浮点越界不该让不透明度跑到区间外
              extrapolate: 'clamp',
            })
          : 1,
      [fadeProgress]
    )
    /*
      基础蒙版的淡出 —— 与翻页进度反向（1 → 0）。
      它压在所有层最上面：进度推到底时它已淡没，画面只剩过渡色板那一层
      （= 改造前 maskStyle 直接等于 tint 时的观感）。
    */
    const baseMaskOpacity = useMemo(
      () =>
        fadeProgress
          ? fadeProgress.interpolate({
              inputRange: [0, 1],
              outputRange: [1, 0],
              extrapolate: 'clamp',
            })
          : null,
      [fadeProgress]
    )
    /*
      两个色板组内部「旧色板」这条进度：0 → 1（1 = 旧层已退出）。

      层级可见度不用乘进来 —— 上面两层容器分别担着「翻页进度」和「1 - 翻页进度」，
      组内这层的不透明度是容器 alpha 的**天然相乘**（嵌套 View 的 alpha 在 Android 上逐级相乘）。
      播放主页（翻页进度 0）时过渡色板组整组 alpha = 0，组里的旧色板自然也不可见。
    */
    /** 渲染一层真高斯线性渐变蒙版。id 由色板内容决定、并兼作 React key（见 makeGradientId） */
    const renderStopsLayer = (
      suffix: string,
      stops: readonly (readonly [string, number])[],
      layerOpacity: Animated.WithAnimatedValue<number>
    ) => {
      const id = makeGradientId(
        `${instanceId}-${item.id}-${suffix}`,
        stops.map(([color, stopOpacity], index) => `${color}|${stopOpacity}|${gaussianOffsets[index]}`).join(';')
      )
      return (
        <Animated.View key={id} style={[styles.absolute, { opacity: layerOpacity }]} pointerEvents="none">
          <Svg key={id} width={rectWidth} height={rectHeight} preserveAspectRatio="none" style={styles.absolute}>
            <Defs>
              <LinearGradient key={id} id={id} x1="0" y1="0" x2="0" y2="1">
                {stops.map(([color, stopOpacity], index) => (
                  <Stop
                    key={gaussianOffsets[index]}
                    offset={gaussianOffsets[index]}
                    stopColor={color}
                    stopOpacity={stopOpacity}
                  />
                ))}
              </LinearGradient>
            </Defs>
            <Rect key={id} width={rectWidth} height={rectHeight} fill={`url(#${id})`} />
          </Svg>
        </Animated.View>
      )
    }

    // 封面缩放 / 位移由参数驱动，用 useMemo 保证引用稳定（否则每次渲染都新建 style 数组，
    // 会让 ImageBackground 的 style 比较失败、白白重设一次 source）。
    const imageStyle = useMemo(
      () => ({ transform: [{ scale: imageScale }, { translateY: imageOffsetY }] }),
      [imageScale, imageOffsetY]
    )

    const handleLoad = useCallback(() => {
      if (instant) {
        // 图层一直是可见状态，这里只需回收旧图层，不播淡入
        onShown(item.id)
        return
      }
      Animated.timing(opacity, {
        toValue: 1,
        duration: 350,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          onShown(item.id)
        }
      })
    }, [blur, instant, item.id, onShown, opacity, trueGaussian])

    const handleError = useCallback(() => {
      onFailed(item.id)
    }, [item.id, onFailed])

    const handleLayerLayout = useCallback(() => {}, [])

    return (
      <Animated.View
        style={[styles.absolute, { opacity }]}
        pointerEvents="none"
        onLayout={handleLayerLayout}
      >
        <BlurBackdropView
          blurRadius={blur}
          trueGaussian={trueGaussian}
          downsampleFactor={trueGaussian ? downsampleFactor : 1}
          forceRenderScript={forceRenderScript}
          freezeBlur={freezeBlur}
          collapsable={false}
          /*
            ② 模糊封面组的整体不透明度 —— 对应参考的 `textureOpacity`。

            参考的 Skia 路径是「不透明底色 + 36% 的模糊封面」叠出来的，所以它的模糊其实很淡；
            我们原来的模糊层是 100% 不透明。这一层 opacity 就是用来等价复现那个权重的：
            值越小，底下的 ① 底色越透出来、模糊封面越退成一层纹理。
          */
          style={textureAlpha >= 1 ? styles.absolute : [styles.absolute, { opacity: textureAlpha }]}
          onBlurStateChange={__DEV__ ? blurStateProbe : undefined}
        >
          <ImageBackground
            source={{ uri: item.pic, headers: defaultHeaders }}
            resizeMode="cover"
            /*
              图片自身的模糊只服务「非真高斯」档（radial 蒙版那条路），真高斯档必须给 0。

              原先这里是 `Platform.Version >= 31 ? 0 : blur` —— 即低版本上「真高斯」拿不到
              原生真高斯，只能退化成 RN 的图片模糊。现在原生侧补了 API 21–30 的 RenderScript
              真高斯兜底，再按 API 版本分流就会在低版本上叠成「图片模糊 + 原生真高斯」双重模糊
              （观感上糊成一团、且白花一次 Fresco 后处理），所以判据改成 trueGaussian。
            */
            blurRadius={trueGaussian ? 0 : blur}
            /*
              真高斯档固定单层（见 TRUE_GAUSSIAN_LAYERS），交叉淡入只能由 ImageView 自己承担：
              同一个 Image 换 source 时由 Fresco 交叉淡入（RN Android 的 fadeDuration →
              `TransitionOptions.setCrossFadeDuration` + `setOldController`），模糊层看到的
              始终是同一张、持续变化的图，不会再出现两层模糊叠加。
              非真高斯档不传，沿用 RN 默认的 300ms，交给图层级的 Animated 淡入淡出去做。
            */
            fadeDuration={trueGaussian ? TRUE_GAUSSIAN_FADE_MS : undefined}
            imageStyle={trueGaussian ? imageStyle : undefined}
            style={styles.absolute}
            onLoad={handleLoad}
            onError={handleError}
          />
        </BlurBackdropView>
        {/*
          ③④ 染色 / 环境色（或原始档的柔化叠加）—— 位置在模糊之上、渐变蒙版之下。
          必须排在下面 Svg 之前（即 z 序更靠下），否则会把蒙版底部那层完全不透明的
          收敛色也一起透出来，页面底部重新变成半透明。
        */}
        {overlays.map((overlay) => (
          <View
            key={overlay.key}
            pointerEvents="none"
            style={[
              styles.absolute,
              { backgroundColor: overlay.color, opacity: overlay.alpha },
            ]}
          />
        ))}
        {/*
          蒙版区（真高斯档：最多四层，自下而上）。

          ⚠️ 这个顺序与不透明度分配是整套过渡的核心，别按直觉调换：

          ① tint 新色板   不透明度 = 翻页进度（停主页时 0，翻过页 ≈1）
          ② tint 旧色板   压在 ① 之上，不透明度 1 → 0（换歌 / 取色完成时）
          ③ base 新色板   压在 ② 之上，不透明度 = 1 - 翻页进度
          ④ base 旧色板   压在 ③ 之上，不透明度 1 → 0（同上）

          - 「保持不变的那层在下、要退场的那层在上」：下面那层始终满不透明，合成结果
            只会「多一层色」、不会「少一层色」，过渡中点不会透出背景（理由见上面的长注释）。
          - 「换内容」与「翻页」是两条正交的轴：翻页换的是用哪套色板（③按进度压在最上面，
            ② 只是被它盖住），换歌换的是色板自身的内容（②在 ① 之上淡出）。同时发生也不打架。
          - 每层的渐变 id 仍由色板内容决定、并兼作 React key（绕 react-native-svg 原生渐变
            按 id 缓存、不重建就不重绘的问题）—— 但旧层一直在场，即使新层的原生节点晚一两帧
            才画出来，屏幕上也不会出现「没有蒙版」的帧。
        */}
        {trueGaussian ? (
          <>
            {/*
              过渡色板组（歌词页「封面主色」）：整组不透明度 = 翻页进度。
              组内「新在下、旧在上」—— 旧色板压在新色板之上淡出。
              旧色板那条淡出进度**不用**再乘组的不透明度：嵌套 View 的 alpha 天然逐级相乘，
              播放主页（组不透明度 0）时组里的一切都不可见。
            */}
            {fadeStops ? (
              <Animated.View
                style={[styles.absolute, { opacity: tintLayerOpacity }]}
                pointerEvents="none"
              >
                {renderStopsLayer('mask-tint-next', fadeStops, 1)}
                {tintCrossfade.previous
                  ? renderStopsLayer('mask-tint-prev', tintCrossfade.previous, tintCrossfade.reverse)
                  : null}
              </Animated.View>
            ) : null}
            {/*
              基础色板组：整组不透明度 = 1 - 翻页进度，压在所有层最上面。
              组内同样是「新在下、旧在上」，用于参数档把封面主色写进 token（`raw` / `auto`）
              时基础色板也会随封面变的情况。
            */}
            <Animated.View
              style={[styles.absolute, baseMaskOpacity ? { opacity: baseMaskOpacity } : null]}
              pointerEvents="none"
            >
              {renderStopsLayer('mask-base-next', gaussianStops, 1)}
              {baseCrossfade.previous
                ? renderStopsLayer('mask-base-prev', baseCrossfade.previous, baseCrossfade.reverse)
                : null}
            </Animated.View>
          </>
        ) : (
          <Animated.View
            style={[styles.absolute, baseMaskOpacity ? { opacity: baseMaskOpacity } : null]}
            pointerEvents="none"
          >
            {/*
              Svg 自身的画布尺寸同样必须用确定数值，不能给 "100%"。
              给百分比时 bbWidth/bbHeight 要等原生测量完成才能解析，首帧解析出来是 0，
              于是蒙版整帧画不出来 —— 用户会先看到一张「裸露的模糊封面」，下一帧才变成渐变。
              配合 preserveAspectRatio="none"，让 viewBox 直接拉伸铺满容器：
              既不依赖父尺寸解析，也不会因为 viewBox 与容器宽高有零点几的舍入差而产生
              等比缩放（等比缩放会让蒙版缩不到容器底边，底部漏出一条未被覆盖的模糊图边缘）。
            */}
            <Svg
              key={gradientId}
              width={rectWidth}
              height={rectHeight}
              preserveAspectRatio="none"
              style={styles.absolute}
            >
              <Defs>
                <RadialGradient key={gradientId} id={gradientId} cx="50%" cy="38%" r="82%" fx="50%" fy="38%">
                  <Stop offset="0" stopColor={washColor} stopOpacity={washStops[0]} />
                  <Stop offset="0.58" stopColor={washColor} stopOpacity={washStops[1]} />
                  <Stop offset="1" stopColor={washColor} stopOpacity={washStops[2]} />
                </RadialGradient>
              </Defs>
              {/*
                这里必须用具体数值，不能用 width="100%" height="100%"。
                react-native-svg 的 VirtualView 把画布尺寸缓存在 canvasWidth/canvasHeight 字段里，
                百分比要经 relativeOnWidth/Height → getCanvasWidth/Height 读取该缓存，而缓存只在
                SvgView 的 prop setter 触发的 clearChildCache() 里失效。本组件被 memo 包裹且
                pic/blur/trueGaussian 在旋转时都不变，Svg 的 props 不会更新，onSizeChanged 也只
                invalidate() 重绘、不清子缓存 —— 于是遮罩会一直按旧方向的画布尺寸绘制
                （横屏切竖屏后只覆盖上半屏，下半屏露出未模糊未压暗的原图）。
                传数值走 NUMBER 分支（value * scale），不读画布缓存，旋转后能正确铺满。
              */}
              <Rect key={gradientId} width={rectWidth} height={rectHeight} fill={`url(#${gradientId})`} />
            </Svg>
          </Animated.View>
        )}
      </Animated.View>
    )
  }
)

const GradientBackgroundInner = memo(({ instanceId = 'gradient-background', pic, blur, trueGaussian = false, height, endColor, opaque = false, maskStyle = 'original', maskStyleFadeProgress, palettePic, tune, forceRenderScript = false, freezeBlur = false, downsampleFactor }: {
  /** 每个可见背景层的稳定标识，供 SVG 渐变缓存隔离和日志定位使用 */
  instanceId?: string
  pic: string
  blur: number
  trueGaussian?: boolean
  /**
   * 不透明模式：完全不渲染照片层与模糊层，只用一层不透明的纵向渐变盖满容器。
   * 用于歌手详情页 —— 画面上不会出现封面的人像轮廓，也不会在照片被裁断处留下直线边缘。
   */
  opaque?: boolean
  /**
   * 渐变遮罩的高度。不传时按窗口高度铺满（播放详情页）。
   * 歌手详情页这类「只占半屏」的用法必须传容器实际高度，否则遮罩按整屏高度绘制、
   * 超出部分被裁掉，渐变就走不到最后一档的终点色，和页面底色之间会出现断层。
   */
  height?: number
  /**
   * 渐变终点色。传入后，最后两档蒙版会平滑过渡到这个颜色并以完全不透明收尾，
   * 用于歌手详情页等「半屏渐变接入纯色列表背景」的场景，消除与页面背景色之间的硬边。
   */
  endColor?: string
  /**
   * 蒙版预设（`playDetail.bgMaskStyle`）—— 只在真高斯档生效。
   *
   * - `original`  原始观感（默认）
   * - `tint`      只换颜色：五档色板按封面主色的色相/饱和度重新着色并整体压暗一档
   * - `blur`      只加强模糊：下限 16→28dp、增益 ×4→×7
   * - `tintBlur`  两者同时
   * - `reference` 只换蒙版结构：单层五档 → 参考实现的两层渐变（主渐变 + 内容护盾），
   *               颜色由封面主色派生、alpha 与 offset 用参考原值（见 buildReferenceMask）
   * - `referenceBlur` 参考蒙版 + 加强模糊
   *
   * 拆成互不干扰的单变量，是为了避免「一次改太多、坏了没法归因」——
   * 详见 `types/app_setting.d.ts` 里该键的注释。
   */
  maskStyle?: LX.AppSetting['playDetail.bgMaskStyle']
  /**
   * 取色图源 —— 需要封面主色时，从哪张图取主色。不传 = 用 `pic` 自己（原有行为）。
   *
   * 「主题模糊渐变」专用：那一档喂进来的是**主题背景图**，但歌词页的「封面主色」蒙版
   * 要的是**当前歌曲封面**的主色 —— 底图换了、取色源不能跟着换，否则染色出来的是
   * 主题图自己的颜色，与播放页那套（随歌变色）对不上。
   */
  palettePic?: string
  /**
   * 蒙版覆盖（`maskStyle` 的运行时值）的过渡进度：0 = 用「未覆盖」的原色板，1 = 用 `maskStyle`。
   *
   * 传了它表示调用方在做**运行时蒙版切换**（播放详情页的歌词页，见 `lyricMaskFade.ts`）。
   * 此时本组件不再让色板切换去驱动渐变 id 重建，而是把两套色板分成两层、只动上层不透明度 ——
   * 否则每次切换都会有两三帧「没有蒙版的裸露模糊封面」，正是「切歌词页一闪一闪」的成因。
   */
  maskStyleFadeProgress?: Animated.Value
  /**
   * 参数调试（`playDetail.bgTune`）—— 见 `core/bgTune.ts`。
   *
   * `tune.enabled === true` 时**接管**整条渲染链：模糊半径 / 降采样 / 封面几何 / 7 层全部由它决定，
   * `maskStyle` 与传入的 `blur` 都不再生效（避免两套控制打架）。
   * 未传或未开启时行为与改造前完全一致。
   */
  tune?: BgTuneParams
  /** 强制使用 RenderScript 路径（软件降级） */
  forceRenderScript?: boolean
  /**
   * 冻结模糊重算（原生 `freezeBlur`）。true 期间只要本层尺寸/半径不变，原生复用上一帧
   * 已糊好的结果，不再重录子树、不再跑高斯；置回 false 会自动作废缓存并重画一帧。
   *
   * 用法：拥有平移动画的一侧（如抽屉开合）在动画开始置 true、结束置 false。
   * 默认 false = 行为与改造前完全一致。开关必须稳定在动画区间内，别逐帧翻转。
   */
  freezeBlur?: boolean
  /**
   * 覆盖原生降采样系数 N（缺省用模块常量 `GAUSSIAN_DOWNSAMPLE_FACTOR`）。
   *
   * 只在真高斯档生效，且**不参与** `tune` 接管（`tune.enabled` 时一律用 `tune.downsample`）。
   * 存在的意义：让窄条实例（抽屉侧栏）单独用更省的 N，而不去改播放详情页等宽幅实例的观感。
   */
  downsampleFactor?: number
}) => {
  const theme = useTheme()
  const { width: winWidth, height: winHeight } = useWindowSize()
  const [layers, setLayers] = useState<LayerItem[]>(() => [{ id: 0, pic }])
  const idRef = useRef(0)
  /*
    真高斯档的单层常驻图源。

    与下面的 layers 队列是两套机制（原因见 TRUE_GAUSSIAN_LAYERS 的注释）：真高斯档必须让
    **同一个 ImageView** 换 source，才能靠 Fresco 交叉淡入、且全程只跑一份全屏真高斯。
    所以这里保存当前图源并就地替换，而不是像 layers 那样再挂一个新图层上去。
  */
  const [currentPic, setCurrentPic] = useState(pic)
  useEffect(() => {
    setCurrentPic((previous) => (previous === pic ? previous : pic))
  }, [pic])
  /*
    真高斯层登记 —— 供「上层平移动画（侧边栏抽屉）掉帧」的诊断读取。
    `trueGaussian` 才是原生每帧重算的那条链；`opaque` 模式压根不渲染照片层与模糊层。
  */
  useEffect(() => {
    if (!trueGaussian || opaque) return
    registerGaussianLayer(instanceId, blur)
    return () => {
      unregisterGaussianLayer(instanceId)
    }
  }, [instanceId, trueGaussian, blur, opaque])
  /*
    容器实测尺寸。蒙版的画布尺寸必须跟着「容器实际布局出来的宽高」走，不能只依赖窗口尺寸：
    横竖屏切换时 windowSizeTools 的更新要经过「外层的尺寸哨兵 onLayout → 异步取窗口尺寸 → 广播」
    这条链路，慢于本容器自身的 layout；只信窗口尺寸就会出现「蒙版还是旧方向的宽度」——
    表现为横屏后左边一半是渐变、右边一半露出没被压住的模糊原图。
    这里直接把容器 onLayout 的数值作为尺寸来源（窗口尺寸降级为未测量前的兜底）。
  */
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 })
  const handleContainerLayout = useCallback(
    (event: { nativeEvent: { layout: { width: number, height: number } } }) => {
      const { width, height: layoutHeight } = event.nativeEvent.layout
      setContainerSize((prev) =>
        prev.width === width && prev.height === layoutHeight ? prev : { width, height: layoutHeight }
      )
    },
    []
  )

  const handlePicChange = useCallback((next: string) => {
    setLayers((previous) => {
      if (previous.length && previous[previous.length - 1].pic === next) return previous
      const nextLayers = [...previous, { id: ++idRef.current, pic: next }]
      const retainedLayers = nextLayers.length <= MAX_BACKGROUND_LAYERS
        ? nextLayers
        : [nextLayers[0], ...nextLayers.slice(-(MAX_BACKGROUND_LAYERS - 1))]
      return retainedLayers
    })
  }, [])

  useEffect(() => {
    // 真高斯档走 currentPic 单层就地替换，不进图层队列
    if (trueGaussian) return
    handlePicChange(pic)
  }, [handlePicChange, pic, trueGaussian])

  const handleShown = useCallback((id: number) => {
    setLayers((previous) => previous.filter((layer) => layer.id === id || layer.id > id))
  }, [])

  const handleFailed = useCallback((id: number) => {
    setLayers((previous) => previous.filter((layer) => layer.id !== id))
  }, [])

  /*
    实际参与渲染的图层列表。

    真高斯档恒为 1 层（id 固定 0、pic 就地替换），非真高斯档沿用 layers 队列。
    用 useMemo 是为了保证 currentPic 不变时对象引用稳定 —— 否则每次渲染都新建
    `[{ id: 0, pic: currentPic }]` 会击穿 Layer 的 memo，白白重渲染整条模糊链。
  */
  const renderedLayers = useMemo<LayerItem[]>(
    () => (trueGaussian ? [{ id: 0, pic: currentPic }] : layers),
    [trueGaussian, currentPic, layers]
  )

  /*
    蒙版预设的两个单变量开关（`playDetail.bgMaskStyle`）。

    `tint` 只在「真高斯 + 无 endColor」时生效：endColor 场景（歌手详情页半屏渐变）的色板
    由调用方按页面底色钉死，换成封面色会破坏「融入页面背景」这个目的。
  */
  const tintMaskEnabled =
    (maskStyle === 'tint' || maskStyle === 'tintBlur') && trueGaussian && !endColor
  const referenceMaskEnabled =
    (maskStyle === 'reference' || maskStyle === 'referenceBlur') && trueGaussian && !endColor
  const strongBlurEnabled =
    maskStyle === 'blur' || maskStyle === 'tintBlur' || maskStyle === 'referenceBlur'
  /*
    歌词页蒙版的「交叉淡入」是否启用。

    调用方（`PageContent`）只在**运行时覆盖**真的生效时下传进度（用户自己就选了封面主色档时
    不下传），所以这里只要「有进度 + 当前档位确实是封面主色」两条。启用后：
    - 主渐变（`gaussianStops`）固定用**未重染**的色板当底；
    - 重染过的色板改由过渡层渲染，不透明度跟随进度。
    于是色板切换不再触发渐变 id 变化、也就不会重建整棵 SVG（切歌词页那一闪的根因）。
  */
  const lyricMaskFadeEnabled = maskStyleFadeProgress != null && tintMaskEnabled
  /*
    参数调试（`playDetail.bgTune`）是否接管渲染。

    接管范围 = **调用方传了 `tune`** + 真高斯 + 非 opaque。

    ⚠️ 2026-09-19 第二版：**判定里不再有 `tune.enabled`**。
    以前关掉「开启参数调试」会回落到主题色板那条**另一套**渲染链
    （封面位移 `DEFAULT_IMAGE_OFFSET_Y = -24`、五档蒙版 alpha 0.32/0.50/0.92/0.97/0.99），
    于是「开启模糊界面」和「参数调试里看到的」变成两套观感：封面位置差 34px、
    整条不透明度曲线都不一样 —— 正是用户报的「封面高度调高了、透明度也变了」。
    用户的契约是：模糊界面**永远**用他调定并被钉进代码的那一套
    （`core/bgTune.ts` 的 `ORIGINAL_TUNE`）。所以这里只认「有没有参数」，
    `enabled` 退回成纯 UI 开关，不再切换渲染链。

    凡是传了 `tune` 的实例一律走参数链：播放详情页 / 设置面板 / 歌单·专辑·歌手头部。
    没传 `tune` 的实例（抽屉、播放列表、操作面板）保持原来的主题色板，不受影响。

    原先还排除 endColor（半屏渐变的终点色由调用方按页面底色钉死），2026-09-19 起放开：
    歌单详情页要用播放详情页那套参数，同时又必须保留「末端收敛到页面底色」这条契约 ——
    收敛交给下面的 `tuneEndCollapse`（把最后一档换成 endColor 并拉出一段纯色带），
    而不是整体放弃接管。
    必须在这里（coverColor 之前）算出来 —— 取封面主色的 hook 要按它决定开不开。
  */
  const tuneEnabled = !!tune && trueGaussian && !opaque
  /*
    封面主色。未开启时传 undefined —— hook 内部直接返回 undefined，不发起任何网络/解码。
    取色是异步的，首帧通常拿不到（除非命中模块级缓存）：此时 buildTintStops / buildReferenceMask
    返回 null、蒙版先回落原始色板，取到色后再切过去。取色与 useCoverLuminance（顶部控件反色）共用
    同一份在途去重，所以这次等待并不会比原有链路多花一次下载。
  */
  const coverColor = useCoverPalette(
    tintMaskEnabled || referenceMaskEnabled || tuneEnabled ? (palettePic || pic) : undefined
  )

  const base = parseColor(theme['c-content-background'])
  const isLightTheme = luminance(base) > 0.55

  /* ==========================================================================
   * 参数调试（`playDetail.bgTune`）—— 开启后接管整条渲染链
   * （接管判定 `tuneEnabled` 已在上面、coverColor 之前算好）
   * ======================================================================== */
  const tunePalette = useMemo(
    () => (tuneEnabled ? deriveTunePalette(coverColor, isLightTheme) : EMPTY_PALETTE),
    [tuneEnabled, coverColor, isLightTheme]
  )
  /*
    参数调试与「封面主色」并存：参数调试继续控制每档 alpha / pos，
    但主渐变的颜色交给封面主色派生。这样调试面板不会因为开启封面主色而失去作用，
    用户仍然可以逐档调整透明度和区域长度。
  */
  const tuneTintStops = useMemo(() => {
    if (!tuneEnabled || !tintMaskEnabled || !tune) return null
    return buildTintStops(
      coverColor,
      isLightTheme,
      // ⚠️ 用「来源基准」而不是 `color`：后者可能是上一首歌回写出来的实际色，
      // 拿它当基准再重染一次，明度会被逐首压低（见 BgTuneStop.src）
      tune.gradient.map((stop) => [stopBaseColor(stop), stop.alpha] as const)
    )
  }, [tuneEnabled, tintMaskEnabled, tune, coverColor, isLightTheme])
  /*
    把参数里的「颜色 token」解析成真正的 css 色。

    取不到封面主色时（首帧、或封面加载失败）`raw` / `auto` / `shield` 会回落到 transparent ——
    此时画面退成「裸露的模糊封面」，而不是变成一片白；底色那层单独回落到主题内容底色，
    避免底部出现一个透出页面背后内容的洞。
  */
  /*
    参数里「颜色 token」→ 真实 css 色，**不带**封面主色重染的那一版。

    单独 memo 出来是为了歌词页的蒙版过渡：基础层要用「未重染」的色板、过渡层用重染过的，
    两者必须由同一份输入算出，否则过渡两端会各自漂移。
  */
  const tuneMainBase = useMemo(
    () =>
      tuneEnabled && tune
        ? tune.gradient.map((stop) =>
            [resolveTuneColor(stopBaseColor(stop), tunePalette, 'transparent'), stop.alpha] as const
          )
        : null,
    [tuneEnabled, tune, tunePalette]
  )
  const tuneResolved = useMemo(() => {
    if (!tuneEnabled || !tune || !tuneMainBase) return null
    return {
      // 底色是「画布底」，兜底必须不透明（否则底部会透出页面背后内容）；其余层兜底用透明，
      // 宁可少一层也别在取色完成前闪一片白
      base: resolveTuneColor(tune.baseColor, tunePalette, toCssRgb(base)),
      tint: resolveTuneColor(tune.tintColor, tunePalette, 'transparent'),
      ambient: resolveTuneColor(tune.ambientColor, tunePalette, 'transparent'),
      // 蒙版过渡期间主渐变必须停在「未重染」那一版，重染过的色板交给过渡层单独渲染
      // （见 lyricFadeStops）—— 否则基础层自己就是重染色，两层叠起来过渡就失去意义。
      main: lyricMaskFadeEnabled ? tuneMainBase : (tuneTintStops ?? tuneMainBase),
      mainOffsets: tune.gradient.map((stop) => stop.pos),
    }
  }, [tuneEnabled, tune, tunePalette, tuneMainBase, tuneTintStops, lyricMaskFadeEnabled, base])
  /*
    [BG-TINT] 取色链**唯一**诊断出口（debug-only）。

    放在 `tuneResolved` 之后而不是 `tintMaskEnabled` 之后：本文件 :1195 附近记过 TDZ 坑，
    `tuneResolved` 是 const，提前读会在 Hermes 下报「未初始化常量」。

    打这一行的目的就一个 —— 让「开关拨了没反应」不用再靠推导，看四个字段即可归因：
    - `tintMaskEnabled=false` ⇒ 没进取色档（override / 档位 / endColor 之一没到位）
    - 整行日志**根本不出现** ⇒ 组件没挂载：`PageContent` 的 `gradientEnabled` 为假
      （`pic` 不是字符串，比如 `theme.dynamicBg` 关且无自定义背景图，`core/init/common.ts:54`）
      或档位根本不是「模糊渐变」。这一格不需要 `hasPic` 字段判，日志为空的本身就是证据。
    - `tintMaskEnabled=true` 且 `coverColor=null` ⇒ 进了链但取色没回来
      （在途 / `Skia.Data.fromURI` 无请求头被拒后退回 `fetch` 失败 / 封面主色是纯白被
      `deriveTunePalette` 判成空板，见 `core/bgTune.ts:159`）
    - 三者都正常但画面没变 ⇒ 只看 `tintAlpha` 与 `tint`：`tint='transparent'` 或 alpha=0 就是没生效

    ⚠️ release 包里这行会被 `transform-remove-console` 剥掉（只留 error/warn），不担心噪音；
    只打 URL 的 scheme 不打全串，避免把封面地址里的签名参数带进日志。
  */
  useEffect(() => {
    if (!tintMaskEnabled && !tuneEnabled) return
    console.log('[BG-TINT]', {
      instanceId,
      maskStyle,
      tintMaskEnabled,
      tuneEnabled,
      hasPic: !!pic,
      picScheme: pic ? `${pic.slice(0, pic.indexOf(':') + 1)}` : null,
      // 只打 host：去掉 scheme、路径、查询串，以及 URL 里的 userinfo（`user:pass@`）
      // —— 够判「是哪家 CDN 不给图」，又不把封面地址里的签名参数带进日志
      picHost: pic
        ? pic
            .replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
            .split('/')[0]
            .replace(/^.*@/, '')
            .split('?')[0]
        : null,
      tintAlpha: tune?.tintAlpha,
      coverColor: coverColor ?? null,
      tint: tuneResolved?.tint ?? null,
    })
  }, [instanceId, maskStyle, tintMaskEnabled, tuneEnabled, pic, tune, coverColor, tuneResolved])
  // 半屏（endColor）在接管场景下的末端收敛：保留参数前 N-1 档、末档换成页面底色，
  // 实现见 `core/bgTune.ts` 的 `collapseTuneIntoEndColor`（纯函数，可单独验证）。
  const tuneEndCollapse = useMemo(
    () =>
      tuneResolved
        ? collapseTuneIntoEndColor(tuneResolved.main, tuneResolved.mainOffsets, endColor)
        : null,
    [tuneResolved, endColor]
  )
  // 歌手详情页等需要「融入页面背景」的场景传入 endColor；
  // 此时用 endColor 作为底层占位色，让封面加载前的纯色区域和页面背景一致，
  // 避免用户先看到白色块再突然变成模糊渐变。
  const washColor = endColor ? endColor : (isLightTheme ? '#FFFFFF' : toCssRgb(base))
  const washStops: [number, number, number] = isLightTheme
    ? [0.38, 0.16, 0.02]
    : [0.24, 0.1, 0.02]
  /*
    「封面主色」预设的着色色板。取不到封面色（含取色中）时返回 null → 回落原始色板。
    useMemo 的依赖都是字符串/布尔，引用稳定，不会击穿 Layer 的 memo。
  */
  const tintStops = useMemo(
    () =>
      tintMaskEnabled
        ? buildTintStops(coverColor, isLightTheme, isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK)
        : null,
    [tintMaskEnabled, coverColor, isLightTheme]
  )
  /*
    「参考蒙版」预设的两层色板。取不到封面色时返回 null → 整条链路回落原始单层蒙版。
    返回的是新对象，但 useMemo 的依赖都是字符串/布尔，引用稳定，不会击穿 Layer 的 memo。
  */
  const referenceMask = useMemo(
    () => (referenceMaskEnabled ? buildReferenceMask(coverColor, isLightTheme) : null),
    [referenceMaskEnabled, coverColor, isLightTheme]
  )
  /*
    过渡层（歌词页「封面主色」）的色板 —— 与基础层同一份输入重染出来的那一版。
    两个分支各自对应自己的基础层：参数调试档用参数里的 token 作底，非参数档用主题色板作底。
    只在过渡启用时才有值；否则整层不渲染，行为与改造前完全一致。
  */
  const lyricFadeStops = useMemo(() => {
    if (!lyricMaskFadeEnabled) return null
    if (tuneEnabled && tune) return tuneTintStops
    return buildTintStops(coverColor, isLightTheme, isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK)
  }, [lyricMaskFadeEnabled, tuneEnabled, tune, tuneTintStops, coverColor, isLightTheme])
  // 真高斯档位的垂直蒙版：按主题取深浅两套配色。
  // GAUSSIAN_STOPS_* 是模块级常量，取到的是稳定引用 —— 不会因为父组件重渲染而击穿 Layer 的 memo。
  const gaussianStops: readonly (readonly [string, number])[] = useMemo(() => {
    // 参数调试 + 半屏：先做末端收敛，其余档位仍完全由参数决定
    if (tuneEndCollapse) return tuneEndCollapse.stops
    // 参数调试优先：⑤ 主渐变完全由参数决定
    if (tuneResolved) return tuneResolved.main
    // 参考蒙版：⑤ 主渐变（rawColor → canvasColor），位置数组见 REF_MAIN_OFFSETS
    if (referenceMask) return referenceMask.main
    const themeStops = (tintStops && !lyricMaskFadeEnabled)
      ? tintStops
      : (isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK)
    if (!endColor) return themeStops
    // 传入终点色时，从第 3 档开始滑向该颜色，并且从 0.66 起就已经是完全不透明的
    // 终点色（配 GAUSSIAN_STOP_OFFSETS_WITH_END 的 0.66 偏移）。
    // 于是容器下部 1/3 是一条纯色带：容器里模糊图层（封面图）的任何裁断边缘
    // 都被它盖死，不会再出现「封面底边成了一条直线」的硬边。
    return [
      themeStops[0],
      themeStops[1],
      [themeStops[2][0], 0.9],
      [endColor, 0.96],
      [endColor, 1.0],
      [endColor, 1.0],
    ] as const
  }, [isLightTheme, endColor, tintStops, referenceMask, tuneResolved, tuneEndCollapse, lyricMaskFadeEnabled])
  const gaussianOffsets = useMemo(() => {
    if (tuneEndCollapse) return tuneEndCollapse.offsets
    if (tuneResolved) return tuneResolved.mainOffsets
    if (referenceMask) return REF_MAIN_OFFSETS
    return endColor ? GAUSSIAN_STOP_OFFSETS_WITH_END : GAUSSIAN_STOP_OFFSETS
  }, [endColor, referenceMask, tuneResolved, tuneEndCollapse])

  // 诊断 effect 的依赖必须在 effect 之前完成初始化。原先 rectWidth/rectHeight
  // 写在 effect 之后，在启用 TDZ 的 Hermes/Babel 配置下会导致首轮渲染读到未初始化常量。
  // 尺寸只依赖容器布局/窗口尺寸，提前计算不会改变渲染结果。
  const rectWidth: number | string = containerSize.width > 0
    ? containerSize.width
    : winWidth > 0
      ? winWidth
      : '100%'
  const rectHeight: number | string = height && height > 0
    ? height
    : containerSize.height > 0
      ? containerSize.height
      : winHeight > 0
        ? winHeight
        : '100%'

  /*
    主渐变诊断日志：专门回答「当前歌曲取到了什么颜色、主渐变是否真正可见、
    如果不可见到底卡在哪一步」。这里打印的是运行时最终传给 SVG 的 stops，
    不是调试面板里尚未经过封面主色重染的模板颜色。

    注意：`mainGradientRequested` / `mainGradientRendered` / `mainGradientVisible`
    是三个不同状态。alpha 全为 0 只能说明「已进入主渐变路径但当前不可见」，
    不能再把它记录成 `mainGradientEnabled: false`，否则会把用户已经打开的功能误报成未开启。
  */
  /*
    ⚠️ 判定必须用「来源基准」：`color` 可能是上一首歌回写出来的字面色（见 `BgTuneStop.src`），
    只看 `color` 会在回写一次之后把「这一档跟随封面」判成 false，取色随即停掉、彻底不再跟随。
  */
  const tuneMainHasDynamicToken = !!tune?.gradient?.some((stop) => {
    const key = stopBaseColor(stop).trim().toLowerCase()
    return key === 'raw' || key === 'auto' || key === 'shield'
  })
  /*
    ③④ 染色 / 环境色（参数调试档），或原始档的柔化叠加层。

    参考在 Android 上恒定走 Skia 路径，而 Skia 路径**没有**柔化层 —— 所以参数调试档
    不放柔化层，否则等于多叠一层参考里不存在的东西，用户照着参考调会一直对不上。
  */
  /*
    柔化叠加层颜色：
    - 非参数调试档（原始界面）：主题内容底色 @ GAUSSIAN_SOFT_OVERLAY_ALPHA
    - 参数调试档：用参数里的 `softOverlayColor` / `softOverlayAlpha`；alpha 为 0 时不渲染该层
      （参考 7 层路径没有这一层，所以参考预设里 `softOverlayAlpha = 0`；原始预设里 = 0.16）。
  */
  const softOverlayColorTune =
    tuneEnabled && tune && tune.softOverlayAlpha > 0
      ? resolveTuneColor(tune.softOverlayColor, tunePalette, toCssRgb(base))
      : null
  const softOverlayColor = !tuneEnabled && trueGaussian ? toCssRgb(base) : softOverlayColorTune
  const overlays = useMemo<readonly OverlayLayer[]>(() => {
    if (tuneEnabled && tune && tuneResolved) {
      const arr: OverlayLayer[] = []
      /*
        ③ 染色层必须**同时**受 `tintMaskEnabled` 约束，不能只看 alpha。

        为什么：`ORIGINAL_TUNE.tintAlpha` 现在是 0.12（取色靠这一层才看得见），而
        `tuneEnabled` 与「取不取色」无关（只判 `!!tune && trueGaussian && !opaque`）。
        若这里只判 `tintAlpha > 0`，则「模糊渐变」档（`maskStyle='original'` ⇒ `tintMaskEnabled=false`）
        也会被压上一层封面主色 —— 那正是这个开关要区分的那两档，一染就区分不出来了。

        加门之后的行为：取色档 = 灰紫蒙版 + 封面色 ③；模糊渐变档 = 纯灰紫（与改造前逐像素一致）；
        没传 `tune` 的实例（抽屉 / 播放列表 / 动作面板）以及首页等 `maskStyle='original'` 的面
        一律 `tintMaskEnabled=false` ⇒ 它们完全不受本层影响。
      */
      if (tune.tintAlpha > 0 && tintMaskEnabled) {
        arr.push({ key: 'tint', color: tuneResolved.tint, alpha: tune.tintAlpha })
      }
      if (tune.ambientAlpha > 0) arr.push({ key: 'ambient', color: tuneResolved.ambient, alpha: tune.ambientAlpha })
      if (softOverlayColorTune) arr.push({ key: 'soft', color: softOverlayColorTune, alpha: tune.softOverlayAlpha })
      return arr
    }
    return softOverlayColor == null
      ? EMPTY_OVERLAYS
      : [{ key: 'soft', color: softOverlayColor, alpha: GAUSSIAN_SOFT_OVERLAY_ALPHA }]
  }, [tuneEnabled, tune, tuneResolved, softOverlayColor, tintMaskEnabled])
  // 模糊与几何：参数调试档全权接管；否则沿用原来的固定值
  const effectiveBlur = tuneEnabled && tune
    ? tune.blur
    : trueGaussian
      ? Math.max(
          blur * (strongBlurEnabled ? GAUSSIAN_BLUR_GAIN_STRONG : GAUSSIAN_BLUR_GAIN),
          strongBlurEnabled ? GAUSSIAN_MIN_BLUR_STRONG : GAUSSIAN_MIN_BLUR
        )
      : Math.max(blur, 0)
  const effectiveDownsample = tuneEnabled && tune
    ? tune.downsample
    : (downsampleFactor ?? GAUSSIAN_DOWNSAMPLE_FACTOR)
  const effectiveImageScale = tuneEnabled && tune ? tune.imageScale : DEFAULT_IMAGE_SCALE
  const effectiveImageOffsetY = tuneEnabled && tune ? tune.imageOffsetY : DEFAULT_IMAGE_OFFSET_Y
  // ① 底色：参数调试档由参数给（含 alpha），否则沿用原来的不透明占位色。
  // ⚠️ 半屏（endColor）场景例外 —— 底色是「封面还没加载出来之前」整块区域的占位色，
  // 用参数里的 `baseColor`（默认纯白）会让歌单/歌手页一进来先闪一下白块，
  // 所以这里仍然钉死成页面底色本身。
  const baseLayerColor = tuneEnabled && tune && tuneResolved
    ? (endColor ? endColor : tuneResolved.base)
    : washColor
  const baseLayerAlpha = tuneEnabled && tune ? tune.baseAlpha : 1
  // ⑦ 噪点层：只在参数调试档、且不透明度 > 0 时渲染
  const noiseAlpha = tuneEnabled && tune ? tune.noiseAlpha : 0

  /*
    不透明模式（歌手详情页）：
    完全不走「照片 + 半透明蒙版」的混合，直接铺一层不透明的纵向渐变色块把照片整个盖死。
    照片层根本不参与渲染，所以画面上不会出现封面的人像轮廓；
    同时因为没有「图层被容器裁断」这件事，也就不存在任何直线边缘。
    终点色统一转成不透明 rgb —— 主题里的 c-main-background 可能是 rgba(...,0.8) 这类带透明度的值，
    直接拿来当渐变终点会让底部重新变成半透明，故丢弃其 alpha。
  */
  if (opaque) {
    const opaqueEnd = toCssRgb(parseColor(endColor || theme['c-main-background']))
    /*
      色号直接复用原来那套蒙版（GAUSSIAN_STOPS_*）的色阶 —— 原本的观感就是它给的，
      区别只在两处：
      1. 全部以完全不透明呈现（原来最上档只有 0.72，会把照片透出来）；
      2. 末尾多接一档「完全不透明的页面底色」，让头部底边和列表背景同色，不留分界。
    */
    const baseStops = isLightTheme ? GAUSSIAN_STOPS_LIGHT : GAUSSIAN_STOPS_DARK
    const opaqueStops: string[] = [...baseStops.map(([color]) => color), opaqueEnd]
    const opaqueOffsets = [0, 0.18, 0.38, 0.58, 0.78, 1]
    return (
      <View style={styles.absolute} pointerEvents="none" onLayout={handleContainerLayout}>
        <Svg width={rectWidth} height={rectHeight} preserveAspectRatio="none" style={styles.absolute}>
          <Defs>
            <LinearGradient id="pd-opaque-gradient" x1="0" y1="0" x2="0" y2="1">
              {opaqueStops.map((color, index) => (
                <Stop
                  key={opaqueOffsets[index]}
                  offset={opaqueOffsets[index]}
                  stopColor={color}
                  stopOpacity={1}
                />
              ))}
            </LinearGradient>
          </Defs>
          <Rect width={rectWidth} height={rectHeight} fill="url(#pd-opaque-gradient)" />
        </Svg>
      </View>
    )
  }

  return (
    <View style={styles.absolute} pointerEvents="none" onLayout={handleContainerLayout}>
      {/* ① 底色。参数调试档由参数给（含 alpha），否则沿用原来的不透明占位色 */}
      <View
        style={[
          styles.absolute,
          baseLayerAlpha >= 1
            ? { backgroundColor: baseLayerColor }
            : { backgroundColor: baseLayerColor, opacity: baseLayerAlpha },
        ]}
      />
      {renderedLayers.map((item) => (
        <Layer
          key={`${instanceId}-${item.id}`}
          instanceId={instanceId}
          item={item}
          blur={effectiveBlur}
          washColor={washColor}
          washStops={washStops}
          trueGaussian={trueGaussian}
          /*
            真高斯档固定单层、图层自身不再做淡入淡出：过渡交给 ImageView 的 fadeDuration
            （见 TRUE_GAUSSIAN_LAYERS）。图层若还从 opacity 0 淡入，会和新图的交叉淡入
            叠成两段动画，反而更顿。
          */
          instant={trueGaussian || !!endColor}
          overlays={overlays}
          textureAlpha={tuneEnabled && tune ? tune.textureAlpha : 1}
          imageScale={effectiveImageScale}
          imageOffsetY={effectiveImageOffsetY}
          downsampleFactor={effectiveDownsample}
          forceRenderScript={forceRenderScript}
          freezeBlur={freezeBlur}
          gaussianStops={gaussianStops}
          gaussianOffsets={gaussianOffsets}
          fadeStops={lyricFadeStops}
          fadeProgress={lyricMaskFadeEnabled ? maskStyleFadeProgress : undefined}
          rectWidth={rectWidth}
          rectHeight={rectHeight}
          onShown={handleShown}
          onFailed={handleFailed}
        />
      ))}
      {/*
        ⑦ 噪点层（仅参数调试档，`noiseOpacity > 0`）—— 参考里它是 Canvas **之外**的兄弟节点，
        所以压在所有渐变之上。作用是抗 banding：大半径模糊 + 多层半透明叠加很容易在大面积
        纯色区拉出可见的色带，极淡的噪点能把台阶打散。

        参考用的是内联 base64 PNG + `resizeMode="repeat"`，我们同样内联一张 32×32 可平铺
        灰度噪点图（见 `@/utils/noiseTexture`）—— 项目里没有 `assets/` 目录，没法 require 图片。

        ⚠️ 不给 Image 传 `pointerEvents`：RN 的 `ImageProps` 不含该字段（TS2769）。
        这里也不需要 —— 外层根 View 已经是 `pointerEvents="none"`，触摸本来就不进这棵子树。
      */}
      {noiseAlpha > 0 ? (
        <Image
          source={{ uri: NOISE_TEXTURE_URI }}
          resizeMode="repeat"
          style={[styles.absolute, { opacity: noiseAlpha }]}
        />
      ) : null}
    </View>
  )
})

/**
 * 对外入口：把「界面调试」（`BgTuneDebugOverlay`）拖拽期间的**内存预览值**合进 `tune`。
 *
 * 为什么订阅放在这一层而不是 `PageContent`：`PageContent` 的背景节点是 `useMemo` 出来的，
 * 预览值变化不会让那个 memo 失效，订阅写在那儿根本不会重渲染。
 * 而这里的 hook 属于本组件自身，预览一变就重渲染 —— 这正是「拖动即所见」需要的。
 *
 * 也不用「同名影子变量」（把 prop 改名后另起一个 `const tune`）的写法：
 * 参数与函数体不允许同名（`Identifier 'tune' has already been declared`），
 * 所以改成外面再包一层。
 *
 * 拖拽期间只写内存值、松手才落盘的原因见 `core/bgTuneDebug.ts`。
 */
export default memo((props: ComponentProps<typeof GradientBackgroundInner>) => {
  const preview = useBgTunePreview()
  return <GradientBackgroundInner {...props} tune={preview ?? props.tune} />
})

const styles = StyleSheet.create({
  absolute: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
})
