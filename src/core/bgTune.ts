/**
 * 播放详情背景「参数调试」模型（`playDetail.bgTune`）。
 *
 * 为什么要有这个模块：蒙版的手感靠改代码调不准 —— 2026-09-18 先后按参考实现的 alpha 曲线、
 * 7 层结构改过两轮，一次「太淡」一次「太浓」，都被判不如原始版本。根因是**一次改太多变量、
 * 改坏了无法归因**。于是把参考实现的**全部可调量**摊开成显式参数，交给用户在设备上自己拧，
 * 配合 `BgTuneDebugOverlay` 的可视化拖拽，直到满意为止。
 *
 * 层结构完全对齐参考 APK 的 `SkiaBackgroundCanvas`（`ref.disasm` 732258，Canvas 6 个子节点
 * + 外层噪点 = **7 层**）：
 *
 * | # | 参考里的东西 | 我们的实现 | 本模型的字段 |
 * |---|---|---|---|
 * | ① | `Rect color={backgroundColor}` | 最底层的纯色 View | `baseColor` / `baseAlpha` |
 * | ② | `Group opacity={textureOpacity}` + Blur + Image | BlurBackdropView（真高斯） | `textureAlpha` |
 * | ③ | `Rect color={imageTintColor}` | 全屏叠加 View | `tintColor` / `tintAlpha` |
 * | ④ | `Rect color={ambientOverlayColor}` | 全屏叠加 View | `ambientColor` / `ambientAlpha` |
 * | ⑤ | `LinearGradient colors={gradientColors}` | 主渐变 Svg | `gradient` |
 * | ⑥ | `LinearGradient colors={contentShieldColors}` | 内容护盾 Svg | `shield` |
 * | ⑦ | `Image` 噪点 + `opacity={noiseOpacity}` | 可平铺噪点贴图 | `noiseAlpha` |
 *
 * ⚠️ 参考的 ② 是「模糊封面**只以 textureOpacity 压在不透明底色上**」，我们的 BlurBackdropView
 * 本身就是不透明的真高斯 —— 用 `textureAlpha` 给整层加 View opacity 来等价实现。
 */

import {
  clamp,
  clampNumber,
  hslToRgb,
  mixRgb,
  parseColor,
  rgbToHsl,
  toCssRgb,
  type Rgb,
} from '@/utils/color'

/** 渐变里的一档 */
export interface BgTuneStop {
  /**
   * 颜色 token。支持：
 * - `#rrggbb` / `rgb()` —— 字面色，原样使用（不做任何护栏）
 * - `raw`   —— 封面主色本身
 * - `auto`  —— 封面主色派生的 `canvasColor`（参考口径，含明度护栏）
 * - `shield`—— 参考的内容护盾色（浅色 `mix(canvas, #fff, 0.22)` / 深色 `#05080c`）
 * - `bg`    —— 主题内容底色（`toCssRgb(theme['c-content-background'])`），
 *            用于精确复刻原始界面的柔化叠加层色（原始界面用的就是它，而非字面色）
 */
  color: string
  /**
   * 颜色**来源基准**。只由「跟随封面主色回写」产生，用户手改 `color` 时清空。
   *
   * 为什么需要它：「封面主色」模式下 `buildTintStops` 会把每一档按封面色相重染，
   * 字面色只贡献自己的**明度**（`l × 0.82`）。如果把重染结果直接写回 `color`
   * 而不记基准，下一首歌就会拿「上一首的重染结果」当基准再乘一次 0.82 ——
   * 切几首之后所有档的明度一起塌到下限，渐变层次全丢。
   *
   * 记了基准之后：渲染 / 派生永远从 `src ?? color` 出发，`color` 只是**上一次算出来的
   * 实际色**（给调试面板输入框显示用），两者始终一致、且不随切歌次数漂移。
   */
  src?: string
  /** 该档不透明度 0–1 */
  alpha: number
  /** 该档在屏幕高度上的位置 0–1（0 = 屏幕顶，1 = 屏幕底） */
  pos: number
}

export interface BgTuneParams {
  /** 总开关：开启后由这套参数**接管**背景渲染，忽略「背景蒙版」预设 */
  enabled: boolean

  /* ---------- 模糊 / 几何 ---------- */
  /** 模糊半径（dp）。自由填，上限 100（原生侧 `setBlurRadius` 也是夹到 100） */
  blur: number
  /** 原生降采样系数 1–16；1 = 关闭降采样（全分辨率模糊） */
  downsample: number
  /** 封面缩放倍数（参考是 `max(imageScale, 1)`） */
  imageScale: number
  /** 封面 Y 位移（px，正数向下） */
  imageOffsetY: number

  /* ---------- 7 层 ---------- */
  /** ① 底色 */
  baseColor: string
  baseAlpha: number
  /** ② 模糊封面组不透明度（参考 `textureOpacity`） */
  textureAlpha: number
  /** ③ 染色（参考 `imageTintColor`） */
  tintColor: string
  tintAlpha: number
  /** ④ 环境色（参考 `ambientOverlayColor`） */
  ambientColor: string
  ambientAlpha: number
  /** ⑤ 主渐变（参考 `gradientColors` / `gradientLocations`） */
  gradient: BgTuneStop[]
  /** ⑦ 噪点不透明度（参考 `noiseOpacity`） */
  noiseAlpha: number

  /* ---------- 柔化叠加层（仅「原始」默认界面有，参考 7 层路径没有） ---------- */
  /**
   * 柔化叠加层颜色 token（同 `baseColor` 的语义：`#rrggbb` / `raw` / `auto` / `shield`）。
   *
   * 原始默认界面在模糊之上压一层低不透明度的柔化叠加（收窄对比度、观感接近磨砂玻璃），
   * 而参考 7 层路径**没有**这一层。参数调试路径要能「开启后和默认模糊界面完全一致」，
   * 就必须能复现这层 —— 否则一开启就丢了一层，对比度肉眼可见地变脏。
   */
  softOverlayColor: string
  /** 柔化叠加层不透明度 0–1（0 = 不渲染该层） */
  softOverlayAlpha: number
}

/* ============================================================================
 * 封面 → 调色板（参考 `createPaletteSeed` 的口径）
 * ========================================================================== */

/** 浅色主题的混色中和色 */
const CANVAS_NEUTRAL_LIGHT = '#cadbd6'
/** 深色主题的混色中和色 */
const CANVAS_NEUTRAL_DARK = '#0c1116'
/** 深色主题的护盾色（常量，不参与混色） */
const SHIELD_DARK = '#05080c'
/** 浅色主题护盾 = mix(canvas, #ffffff, 0.22) */
const SHIELD_WHITE_MIX = 0.22

const MIX_LIGHT = { base: 0.08, bGain: 0.22, bRef: 0.42, sGain: 0.16, sRef: 0.18, min: 0.06, max: 0.34 }
const MIX_DARK = { base: 0.22, bGain: 0.58, bRef: 0.34, sGain: 0.22, sRef: 0.20, min: 0.22, max: 0.62 }

/**
 * 明度护栏 —— 我们对参考的**唯一**偏离。
 *
 * 参考那套 `canvasColor ≈ 封面主色` 的前提是它自己有配套的文字反色；我们播放详情页的文字色是
 * 主题固定的，所以「深色封面 + 浅色主题」会推出「深背景 + 深字」这种读不出来的组合。
 * 只对 `auto` 生效，字面色（`#rrggbb`）一律原样使用，保证手填值所见即所得。
 */
const CANVAS_LIGHTNESS_LIGHT = { min: 0.58, max: 0.94 }
const CANVAS_LIGHTNESS_DARK = { min: 0.06, max: 0.55 }

export interface BgTunePalette {
  /** 封面主色（取不到时为 null） */
  raw: Rgb | null
  /** 派生底色（取不到封面时为 null） */
  canvas: Rgb | null
  /** 派生护盾色（取不到封面时为 null） */
  shield: Rgb | null
}

export const EMPTY_PALETTE: BgTunePalette = { raw: null, canvas: null, shield: null }

/**
 * 由封面主色派生调色板。口径与 `createPaletteSeed` 逐字一致，
 * 只多一个明度护栏（见上）。
 */
export const deriveTunePalette = (
  coverHex: string | undefined,
  isLightTheme: boolean
): BgTunePalette => {
  if (!coverHex) return EMPTY_PALETTE
  const raw = parseColor(coverHex)
  // parseColor 解析失败兜底返回纯白 —— 纯白当封面主色说明取色没成功
  if (raw.r === 255 && raw.g === 255 && raw.b === 255) return EMPTY_PALETTE

  const { h, s, l } = rgbToHsl(raw)
  const mix = isLightTheme ? MIX_LIGHT : MIX_DARK
  const factor = clamp(
    mix.base + mix.bGain * (l - mix.bRef) + mix.sGain * (mix.sRef - s),
    mix.min,
    mix.max
  )
  const neutral = parseColor(isLightTheme ? CANVAS_NEUTRAL_LIGHT : CANVAS_NEUTRAL_DARK)
  const mixed = mixRgb(raw, neutral, factor)
  const guard = isLightTheme ? CANVAS_LIGHTNESS_LIGHT : CANVAS_LIGHTNESS_DARK
  const mixedHsl = rgbToHsl(mixed)
  const canvas = hslToRgb(h, mixedHsl.s, clamp(mixedHsl.l, guard.min, guard.max))
  const shield = isLightTheme
    ? mixRgb(canvas, parseColor('#ffffff'), SHIELD_WHITE_MIX)
    : parseColor(SHIELD_DARK)

  return { raw, canvas, shield }
}

/**
 * 把一个颜色 token 解析成最终色。
 *
 * 取不到封面主色时，`raw` / `auto` / `shield` 一律回落到 `fallbackCss`（调用方通常传透明色
 * 或主题色），**不会**静默变成纯白 —— 否则用户会以为「参数填了没反应」。
 */
export const resolveTuneColor = (
  token: string,
  palette: BgTunePalette,
  fallbackCss: string
): string => {
  const key = (token || '').trim().toLowerCase()
  if (key === 'raw') return palette.raw ? toCssRgb(palette.raw) : fallbackCss
  if (key === 'auto') return palette.canvas ? toCssRgb(palette.canvas) : fallbackCss
  if (key === 'shield') return palette.shield ? toCssRgb(palette.shield) : fallbackCss
  if (key === 'bg') return fallbackCss
  return token
}

/**
 * 这一档派生颜色时用的**基准**（见 `BgTuneStop.src`）。
 *
 * 有 `src` 说明 `color` 是「跟随封面主色」回写出来的实际色，必须回到原始基准重算，
 * 否则每切一首歌就把上一首的结果再重染一遍。
 */
export const stopBaseColor = (stop: BgTuneStop): string => stop.src ?? stop.color

/**
 * 把「渲染器算出来的实际色」回写进档位（用户选的「第一条路」：配置里存实际色，
 * 调试面板的颜色输入框因此跟着封面主色变）。
 *
 * 三条自保约束，缺一条就会把配置写坏：
 * - `rendered` 为空（取色没回来）**不动** —— 否则会把 fallback 透明色写死进去，token 永久丢失；
 * - 算出来和当前 `color` 一样就**返回原数组引用**，调用方据此跳过写设置，避免「写完触发重渲染
 *   → 再算 → 再写」的死循环；
 * - `src` 只记第一次（用 `??`），用户中途手改过颜色后由调用方清空 `src` 重新起算。
 *
 * @param rendered 与 `stops` **逐档对应**的实际渲染色（`buildTintStops` / `resolveTuneColor` 的结果）
 * @returns 有变化返回新数组；无变化返回**同一个引用**
 */
export const applyCoverToStops = (
  stops: BgTuneStop[],
  rendered: readonly string[]
): BgTuneStop[] => {
  let changed = false
  const next = stops.map((stop, index) => {
    const color = rendered[index]
    if (!color || color === stop.color) return stop
    changed = true
    return { ...stop, color, src: stop.src ?? stop.color }
  })
  return changed ? next : stops
}

/* ============================================================================
 * 两套预设：
 * - ORIGINAL_TUNE  = **软件默认模糊界面参数**（2026-09-19 由用户在设备上逐档调定后导出，
 *                   直接钉为默认）。一处定义、三处复用：`playDetail.bgTune` 的默认值、
 *                   调试面板「重置」/「填入默认模糊预设」的目标、`normalizeBgTune`
 *                   缺字段时的兜底 —— 三者同一份，保证「开启模糊界面」在任何入口
 *                   拿到的都是这一套观感。
 * - REFERENCE_TUNE = 参考 APK（`createSurfaceScheme` 非 lyric 分支）的实测研究数据。
 *                   仅保留作对照，不作为用户进入调节时的起始值，避免调节目标与实际
 *                   模糊界面分叉。
 * ========================================================================== */

/**
 * 软件默认模糊界面参数。
 *
 * 由来：用户在参数调试面板逐档拧出来的最终稿，导出后原样钉为默认（见 doc §15）。
 * 与更早那版「精确复刻 `bgMaskStyle:'original'` 渲染链」的差异：
 *
 * - `enabled: true` —— 默认就由参数接管，用户开启模糊界面看到的**就是**这一套，
 *   而不是「先复刻一份默认观感、再等用户手动打开调试」；
 * - ⑤ 主渐变 5 档 → 4 档，位置是拖出来的 `0 / 0.5 / 0.75 / 1`，首档 alpha 压到 0.01
 *   （顶部近乎留白，把渐变重心整体下移）；
 * - 封面 Y 位移 `-24` → `10`（封面向下挪，避开顶部区域）；
 * - 模糊 / 降采样 / 缩放保持默认界面的 `20 / 6 / 1.35`；④ 环境色 ⑦ 噪点仍为 0；
 *   柔化叠加层仍为 `bg @ 0.16`；
 * - **③ 染色 `auto @ 0.12`（2026-10-30 打开）** —— 原先 ③ 为 0 时，"取色"只能经 ⑤ 那四档
 *   生效，而 ⑤ 的明度被字面色钉死（`TINT_LIGHTNESS_FACTOR = 0.82`），纯色/暗色封面的歌
 *   几乎读不出变化 ⇒ 整屏可感知的那一层只能由 ③ 提供。
 *   取 `auto` 而不是 `raw`：`raw` 是封面主色原值，深色封面以 0.12 压满全屏会把整页压暗，
 *   浅色主题的深色正文读不出来（这正是 {@link deriveTunePalette} 明度护栏要防的组合）；
 *   `auto` = 带护栏的 canvas 色，只带色相/饱和度、明度恒在安全区。
 *   取不到主色时 `resolveTuneColor` 回落 `fallbackCss`（传 `transparent`）⇒ 不会凭空染一层白。
 *
 * ⚠️ 只在浅色主题下调过：⑤ 的 4 档全是字面色（不是 `raw` / `auto` 派生 token），深色主题下
 * 既不随封面变化、也不随主题翻转，属已知取舍（上一版预设同样只覆盖浅色）。
 *
 * ⚠️ 每档的 `src` 是「跟随封面主色回写」的来源基准（见 `BgTuneStop.src`）。这里是字面色、
 * `src === color`，带与不带渲染结果完全一致；保留是为了与用户导出的文本逐字一致。
 */
export const ORIGINAL_TUNE: BgTuneParams = {
  enabled: true,
  blur: 20,
  downsample: 6,
  imageScale: 1.35,
  imageOffsetY: 10,
  baseColor: '#FFFFFF',
  baseAlpha: 1,
  textureAlpha: 1,
  tintColor: 'auto',
  tintAlpha: 0.12,
  ambientColor: '#FFFFFF',
  ambientAlpha: 0,
  gradient: [
    { color: '#B7B0C1', alpha: 0.01, pos: 0, src: '#B7B0C1' },
    { color: '#C9C2D1', alpha: 0.5, pos: 0.5, src: '#C9C2D1' },
    { color: '#F1EFF3', alpha: 0.85, pos: 0.75, src: '#F1EFF3' },
    { color: '#FAF9FB', alpha: 0.95, pos: 1, src: '#FAF9FB' },
  ],
  noiseAlpha: 0,
  softOverlayColor: 'bg',
  softOverlayAlpha: 0.16,
}

/** 深拷贝一份原始默认界面预设（避免调用方改到模块级常量） */
export const cloneOriginalTune = (): BgTuneParams => ({
  ...ORIGINAL_TUNE,
  gradient: ORIGINAL_TUNE.gradient.map((s) => ({ ...s })),
})

/**
 * 软件默认模糊界面参数的**版本号**（哨兵键 `playDetail.bgTuneRev` 的期望值）。
 *
 * ⚠️ 改 {@link ORIGINAL_TUNE} 时**必须 +1**。
 *
 * 为什么需要它：`config/setting.ts` 的 `mergeSetting` 对**已存在**的键只保留存储值、
 * 不回落到默认值。所以只要设备上存过一次 `playDetail.bgTune`，以后无论怎么改
 * `ORIGINAL_TUNE`，那台设备都拿不到 —— 症状就是「默认值怎么改都没反应，
 * 开启模糊界面仍是旧观感，跟参数调试里看到的不一样」。
 *
 * 版本号让「存储里那份参数属于哪一版」变得可判定，于是两处都能把它纠回来：
 * - **读取侧** {@link resolveBgTune}：版本号对不上就直接拿 `cloneOriginalTune()` 渲染。
 *   运行中的实例、热重载、乃至不清数据的升级都**立即一致，不需要重启**；
 * - **启动侧** `config/setting.ts` 的 `initSetting`：把存储里的值就地覆写，
 *   让落盘数据自洽（下次冷启动同样正确）。
 *
 * ⚠️⚠️ **这个版本号刻意不放进 `config/defaultSetting.ts`**（v2 起）。
 * v1 时它是默认值里的一个键，而 `initSetting` 落盘的是「默认值 ∪ 存储值」的整个对象 ——
 * 于是**每台设备启动一次就会白得一个 `bgTuneRev = 1`**，读取侧因此认为
 * 「用户在当前版本下改过」，把存储里那串旧参数原样采信 ⇒ 版本号形同虚设、
 * 改多少次默认值都传不到设备上（2026-09-19 踩过）。现在只有两条路能写这个键：
 * ① 用户在参数面板 / 调试界面里**真改了一次参数**（`core/common.ts` 的 `updateSetting` 盖章）；
 * ② `config/setting.ts` 的 `initSetting` 迁移时与 `cloneOriginalTune()` **成对**写入。
 *
 * 改 {@link ORIGINAL_TUNE} 时 +1 本常量即可（键不参与渲染，只是「这是哪一版」的标记）。
 */
export const BG_TUNE_REV = 3

/**
 * 读「参数调试」参数时的统一解析口径 —— 保证**任何入口拿到的都是当前代码版本的
 * 默认模糊界面参数**，除非用户是在当前版本下亲手改过它。
 *
 * 版本号一致 ⇒ 原样返回存储值（保住对象引用，避免击穿下游 memo）；
 * 对不上 ⇒ 返回 `cloneOriginalTune()`，即那一份用户调定并钉进代码的默认参数。
 *
 * ⚠️ 只有「用户在当前版本下改过」才会让版本号一致，所以旧设备不会卡在旧值上；
 * 而用户在参数面板 / 调试界面里的每一次改动都会被 `updateSetting()` 盖章，
 * 因此也不会被本函数当成旧版默认值丢掉。
 */
export const resolveBgTune = (
  stored: BgTuneParams | undefined | null,
  rev: unknown
): BgTuneParams => (stored && rev === BG_TUNE_REV ? stored : cloneOriginalTune())

/**
 * 参考预设。数值逐项来自 `ref.disasm` 的 `createSurfaceScheme`（第十六轮逐行重读）：
 * `textureOpacity 0.36` / `imageTint 0.06` / `ambientOverlay 0.03` / `r12 0.34` / `r11 0.12`
 * / `gradientLocations [0,0.34,0.78,1]` / `contentShieldLocations [0,0.22,0.54,0.82,1]`
 * / `noiseOpacity 0.016`。
 *
 * `imageScale` 取 1.16（参考几何比我们保守）；`blur` 取 16 对齐参考原生路径硬编码的
 * `blurAmount: 16`。参考 7 层路径**没有**柔化叠加层 ⇒ `softOverlayAlpha = 0`。
 */
export const REFERENCE_TUNE: BgTuneParams = {
  enabled: false,
  blur: 16,
  downsample: 6,
  imageScale: 1.16,
  imageOffsetY: 0,
  baseColor: 'auto',
  baseAlpha: 1,
  textureAlpha: 0.36,
  tintColor: 'auto',
  tintAlpha: 0.06,
  ambientColor: 'shield',
  ambientAlpha: 0.03,
  gradient: [
    { color: 'raw', alpha: 0.0748, pos: 0 },
    { color: 'raw', alpha: 0.34, pos: 0.34 },
    { color: 'auto', alpha: 0.42, pos: 0.78 },
    { color: 'auto', alpha: 1, pos: 1 },
  ],
  noiseAlpha: 0.016,
  softOverlayColor: '#FFFFFF',
  softOverlayAlpha: 0,
}

/** 深拷贝一份参考预设（避免调用方改到模块级常量） */
export const cloneReferenceTune = (): BgTuneParams => ({
  ...REFERENCE_TUNE,
  gradient: REFERENCE_TUNE.gradient.map((s) => ({ ...s })),
})

/* ============================================================================
 * 归一化 —— 存储里的值可能是旧版本 / 手改 / 云端同步来的脏数据
 * ========================================================================== */

/** 把任意值收敛成一个合法色档 */
const normalizeStop = (raw: unknown, fallback: BgTuneStop): BgTuneStop => {
  if (raw == null || typeof raw !== 'object') return { ...fallback }
  const o = raw as Partial<BgTuneStop>
  const stop: BgTuneStop = {
    color: typeof o.color === 'string' && o.color.trim() ? o.color.trim() : fallback.color,
    alpha: clampNumber(o.alpha, 0, 1, fallback.alpha),
    pos: clampNumber(o.pos, 0, 1, fallback.pos),
  }
  // `src` 可以没有（默认预设 / 用户手改后），有就必须保住 —— 丢了基准，明度会逐首漂移
  if (typeof o.src === 'string' && o.src.trim()) stop.src = o.src.trim()
  return stop
}

/**
 * 一层的档数上下限。
 *
 * 下限 2：少于两档构不成渐变（`LinearGradient` 至少要两个 stop）。
 * 上限 12：再多在拖拽界面上会糊成一片、抓都抓不住，渐变本身也看不出差别了。
 */
export const MIN_STOPS = 2
export const MAX_STOPS = 12

/** 第 index 档在共 total 档里的「均匀分布」位置（档数被用户改过时的通用兜底） */
const evenPos = (index: number, total: number) => (total <= 1 ? 0 : index / (total - 1))

/**
 * 把任意值收敛成一组合法色档。
 *
 * 分两种情形：
 * - **档数与默认预设一致**：逐档用默认模糊预设兜底，保住实际默认界面的精确数值；
 * - **档数被用户改过**（新增 / 删除档，见 `addStop` / `removeStop`）：按
 *   「均匀分布位置 + 通用兜底」收敛；若位置序列本身乱序，则整体回落到均匀分布 ——
 *   `LinearGradient` 的 stop 一旦乱序，整条渐变会直接失效。
 *
 * 档数低于 `MIN_STOPS` 或根本不是数组时，整组回落到默认模糊预设。
 */
const normalizeStops = (raw: unknown, fallback: BgTuneStop[]): BgTuneStop[] => {
  if (!Array.isArray(raw)) return fallback.map((s) => ({ ...s }))
  if (raw.length === fallback.length) {
    return fallback.map((f, i) => normalizeStop(raw[i], f))
  }
  if (raw.length < MIN_STOPS) return fallback.map((s) => ({ ...s }))

  const list = raw.slice(0, MAX_STOPS)
  const stops = list.map((item, i) =>
    normalizeStop(item, { color: 'auto', alpha: 0.3, pos: evenPos(i, list.length) })
  )
  /*
    位置序列本身不合法（乱序）时整体改成**均匀分布**，而不是逐个把越界的压回上一个位置 ——
    后者会把好几个档压到同一个点上，得到一条「只剩两种颜色」的退化渐变，比均匀分布更糟。

    正常路径（拖拽 `moveStop` / `moveInterval`、增删档 `addStop`）产出的位置永远单调，
    走不到这个分支；这里只兜住手改过的存档 / 旧版本数据。
  */
  if (!stops.every((s, i) => i === 0 || s.pos >= stops[i - 1].pos)) {
    return stops.map((s, i) => ({ ...s, pos: evenPos(i, stops.length) }))
  }
  return stops
}

const normalizeColorToken = (raw: unknown, fallback: string): string =>
  typeof raw === 'string' && raw.trim() ? raw.trim() : fallback

/**
 * 归一化整个参数对象。**逐字段**回落，一个字段坏了不会把整份配置清空。
 * 用于 `config/setting.ts` 的脏值纠正，以及运行时读取时的兜底。
 */
export const normalizeBgTune = (raw: unknown): BgTuneParams => {
  // 缺字段/旧存档统一回落到实际默认模糊界面，而不是参考 APK 研究预设。
  // 否则旧配置一旦少一个字段，就会悄悄拼出第三套观感，破坏「开启调试前后零差异」。
  const d = ORIGINAL_TUNE
  if (raw == null || typeof raw !== 'object') return cloneOriginalTune()
  const o = raw as Partial<BgTuneParams>
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : d.enabled,
    blur: clampNumber(o.blur, 0, 100, d.blur),
    downsample: clampNumber(o.downsample, 1, 16, d.downsample),
    imageScale: clampNumber(o.imageScale, 1, 3, d.imageScale),
    imageOffsetY: clampNumber(o.imageOffsetY, -400, 400, d.imageOffsetY),
    baseColor: normalizeColorToken(o.baseColor, d.baseColor),
    baseAlpha: clampNumber(o.baseAlpha, 0, 1, d.baseAlpha),
    textureAlpha: clampNumber(o.textureAlpha, 0, 1, d.textureAlpha),
    tintColor: normalizeColorToken(o.tintColor, d.tintColor),
    tintAlpha: clampNumber(o.tintAlpha, 0, 1, d.tintAlpha),
    ambientColor: normalizeColorToken(o.ambientColor, d.ambientColor),
    ambientAlpha: clampNumber(o.ambientAlpha, 0, 1, d.ambientAlpha),
    gradient: normalizeStops(o.gradient, d.gradient),
    noiseAlpha: clampNumber(o.noiseAlpha, 0, 1, d.noiseAlpha),
    softOverlayColor: normalizeColorToken(o.softOverlayColor, d.softOverlayColor),
    softOverlayAlpha: clampNumber(o.softOverlayAlpha, 0, 1, d.softOverlayAlpha),
  }
}

/** 两份参数是否等价（用于「值没变就别写设置」） */
export const isSameBgTune = (a: BgTuneParams, b: BgTuneParams) =>
  JSON.stringify(a) === JSON.stringify(b)

/**
 * 把当前参数导出成一段可直接贴出去的文本（「一键复制配置」用）。
 *
 * 刻意用**格式化 JSON** 而不是紧凑 JSON：
 * - 用户自己也能一眼扫出哪一层不对劲，不用去数逗号；
 * - 不透明度全是 `0.0748` 这种精度，JSON 能原样保真，不会被四舍五入掉；
 * - `normalizeBgTune` 对缺字段 / 多字段 / 脏值都容错，所以这段文本**贴回来就能直接用**
 *   （加任何前缀标记反而会让 `JSON.parse` 失败，得不偿失）。
 *
 * 注意 `playDetail.bgTune` 是**全局**键（不在 `playDetail.profiles` 里），
 * 所以这一段文本已经自洽，不需要额外带上方向 / 档案信息。
 */
export const formatBgTune = (tune: BgTuneParams): string => JSON.stringify(tune, null, 2)

/**
 * 从剪贴板文本解析一份可导入的背景参数。
 *
 * 除了本应用「复制配置」生成的纯 JSON，也接受聊天工具常见的 ```json ... ``` 包裹，
 * 并兼容用户复制了包含 `playDetail.bgTune` 外壳的对象。最终统一经过 normalizeBgTune，
 * 因此缺字段、越界值、旧版本字段都不会直接进入渲染链。
 */
export const parseBgTune = (text: string): BgTuneParams => {
  const source = text
    .replace(/^\uFEFF/, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()
  if (!source) throw new Error('empty bgTune clipboard')

  let parsed: unknown
  try {
    parsed = JSON.parse(source)
  } catch {
    /*
      聊天窗口经常只复制到一个属性片段，例如：

        "gradient": [ ... ]

      它不是独立 JSON，但可以安全地补上对象大括号再导入。
      这也兼容用户只复制本次调节的 gradient 片段，而不要求重新手抄整份配置。
    */
    try {
      parsed = JSON.parse(`{${source.replace(/,\s*$/, '')}}`)
    } catch {
      throw new Error('invalid bgTune JSON')
    }
  }

  if (Array.isArray(parsed)) {
    // 只粘贴渐变数组时，按 gradient 处理，其余字段按当前默认值补齐。
    parsed = { gradient: parsed }
  }
  if (parsed == null || typeof parsed !== 'object') {
    throw new Error('bgTune JSON must be an object')
  }

  const object = parsed as Record<string, unknown>
  const candidate = object['playDetail.bgTune']
  const raw = candidate && typeof candidate === 'object' && !Array.isArray(candidate) ? candidate : object
  const knownKeys = [
    'enabled',
    'blur',
    'downsample',
    'imageScale',
    'imageOffsetY',
    'baseColor',
    'baseAlpha',
    'textureAlpha',
    'tintColor',
    'tintAlpha',
    'ambientColor',
    'ambientAlpha',
    'gradient',
    'noiseAlpha',
    'softOverlayColor',
    'softOverlayAlpha',
  ]
  if (!knownKeys.some((key) => key in raw)) throw new Error('not a bgTune configuration')

  return normalizeBgTune(raw)
}

/* ============================================================================
 * 拖拽编辑器用的工具
 * ========================================================================== */

/** 可被拖拽编辑的渐变层 —— 原来还有 ⑥ 内容护盾，用户要求整层删除（2026-09-19） */
export type BgTuneGradientKey = 'gradient'

/** 取某一层的最小/最大位置，用于把拖拽夹在该层的合法区间内 */
export const getStopBounds = (stops: BgTuneStop[], index: number): { min: number, max: number } => {
  const min = index === 0 ? 0 : stops[index - 1].pos
  const max = index === stops.length - 1 ? 1 : stops[index + 1].pos
  return { min, max }
}

/**
 * 移动一个色档的位置。**保持数组单调不减** ——
 * 否则 `LinearGradient` 的 stop 会乱序，渲染结果不可预期（甚至整条渐变失效）。
 * 用「夹在左右邻居之间」而不是「排序后重排」：拖拽时手感连续，不会出现档位跳位。
 */
export const moveStop = (stops: BgTuneStop[], index: number, nextPos: number): BgTuneStop[] => {
  const { min, max } = getStopBounds(stops, index)
  const pos = clamp(nextPos, min, max)
  return stops.map((s, i) => (i === index ? { ...s, pos } : s))
}

/**
 * 整体平移一个区间（拖拽「渲染区」）。
 *
 * 区间的两个端点（第 i 与第 i+1 档）一起移动，位移量夹在「不越过左右邻居」的范围内，
 * 于是整段渐变的分档比例不变、只是整体上下挪 —— 这正是「拖动渲染区」的语义。
 */
export const moveInterval = (
  stops: BgTuneStop[],
  index: number,
  delta: number
): BgTuneStop[] => {
  if (index < 0 || index + 1 >= stops.length) return stops
  const leftBound = index === 0 ? 0 : stops[index - 1].pos
  const rightBound = index + 2 >= stops.length ? 1 : stops[index + 2].pos
  const start = stops[index].pos
  const end = stops[index + 1].pos
  // 位移量同时受左右两侧余量约束
  const clampedDelta = clamp(delta, leftBound - start, rightBound - end)
  return stops.map((s, i) =>
    i === index || i === index + 1 ? { ...s, pos: clamp(s.pos + clampedDelta, 0, 1) } : s
  )
}

/* ============================================================================
 * 增删档 —— 「自己设置一片新的区域」
 *
 * 需求原话：「目前有 3 个区域可以调节，我想后来能改成 4 个区域、5 个区域，甚至更多区域」。
 * 一个「区域」= 相邻两档之间的区间，所以**加一个区域 = 插一档**（把一段拆成两段）。
 * ========================================================================== */

/**
 * 找出跨度最大的那个区间的下标。
 * 「新增一档」默认落在这里 —— 用户最可能想细分的，就是当前最粗的那一段。
 */
export const largestGapIndex = (stops: BgTuneStop[]): number => {
  let best = 0
  let bestGap = -1
  for (let i = 0; i + 1 < stops.length; i++) {
    const gap = stops[i + 1].pos - stops[i].pos
    if (gap > bestGap) {
      bestGap = gap
      best = i
    }
  }
  return best
}

/**
 * 在某个区间里插一档（`interval` 为区间下标；不传则插在跨度最大的那个区间）。
 *
 * 落点与取值刻意做成**不改变画面**：
 * - 位置取区间中点；
 * - 颜色沿用左邻居的 token（`raw` / `auto` / `shield` 是派生 token，没法做数值插值）；
 * - 不透明度取左右邻居的平均。
 *
 * 于是「新增一档」只是把一段渐变拆成两段、方便继续细调，画面本身纹丝不动。
 * 唯一无法完全等价的情形是**左右邻居颜色 token 不同**时：颜色过渡会被压到后半段，
 * 观感略有偏移，手动调一下新档的颜色即可。
 *
 * 已达 `MAX_STOPS` 或不足 `MIN_STOPS` 时原样返回。
 */
export const addStop = (stops: BgTuneStop[], interval?: number): BgTuneStop[] => {
  if (stops.length >= MAX_STOPS) return stops
  if (stops.length < MIN_STOPS) return stops
  const index =
    interval == null
      ? largestGapIndex(stops)
      : clamp(Math.round(interval), 0, stops.length - 2)
  const left = stops[index]
  const right = stops[index + 1]
  const next = stops.slice()
  next.splice(index + 1, 0, {
    color: left.color,
    // 明暗同样取两侧中值：不加这一档会突然跳回「未调过」的亮度，在渐变里是一道硬边
    alpha: (left.alpha + right.alpha) / 2,
    pos: (left.pos + right.pos) / 2,
  })
  return next
}

/**
 * 删掉第 `index` 档。档数已到 `MIN_STOPS` 下限、或下标越界时原样返回。
 *
 * ⚠️ 与 `addStop` 不同，删除**一定会改变画面** —— 这是语义决定的，不做补偿。
 */
export const removeStop = (stops: BgTuneStop[], index: number): BgTuneStop[] => {
  if (stops.length <= MIN_STOPS) return stops
  if (index < 0 || index >= stops.length) return stops
  return stops.filter((_s, i) => i !== index)
}

/* ============================================================================
 * 半屏场景（歌手 / 歌单 / 专辑详情页头部）的末端收敛
 * ========================================================================== */

/**
 * 页面底色里混入封面主色的比例（{@link tintPageBase} 的默认值）。
 *
 * 0.08 是「看得出来不再是死白、但还不会被认成灰底」的量级：白底混 8% 一个中明度封面色
 * 大约落到 `rgb(249,249,250)`，与纯白的差约 6/255 —— 因为整页统一换成这个色、
 * 没有纯白作对照，观感只会是「没那么刺眼」。
 */
export const PAGE_BASE_TINT_RATIO = 0.08

/**
 * 半屏详情页的**页面底色微调**：把页面底色与封面主色按 `ratio` 混合。
 *
 * 为什么需要：歌单 / 歌手 / 专辑页的列表区底色就是主题的 `c-main-background`
 * （`theme/themes/createThemes.js` 里浅色主题一律 `rgba(255,255,255,1)`），
 * 头部渐变末端又必须收敛到这个色、否则交接处会出现色差硬边。
 * 于是「底部一片死白」是**结构决定的**，只改头部无解。
 *
 * 做法：把页面底色本身混入少量封面主色，头部收敛终点（`endColor`）与列表底色**同时**
 * 换用这个色 —— 整页统一基调、交接处零色差，底色也不再是纯白，
 * 接近「封面化开成一片柔和的淡底」的观感。
 *
 * ⚠️ 封面主色未取到（首帧 / 取色失败）时原样返回 `baseColor`，退化为原来的行为。
 * `analyzeCover` 有模块级缓存 + 在途去重，多个 hook 盯同一张封面只下载/解码一次。
 */
export const tintPageBase = (
  baseColor: string,
  coverColor: string | undefined,
  ratio: number = PAGE_BASE_TINT_RATIO
): string => {
  if (!coverColor || ratio <= 0) return baseColor
  return toCssRgb(mixRgb(parseColor(baseColor), parseColor(coverColor), Math.min(ratio, 1)))
}

/**
 * 参数调试接管 + **半屏**（渲染侧传了 `endColor`）时的**末端收敛**。
 *
 * 全屏场景（播放详情页）最后一档是什么颜色、多少不透明度都由用户说了算；半屏头部不行 ——
 * 它的渐变必须在容器底边之前走完、并以一段完全不透明的 `endColor` 色带收尾，否则会露出
 * 模糊封面的裁断边缘、或与下方列表背景不同色，出现一条硬边。
 *
 * 做法：保留参数的前 N-1 档；从倒数第二档的**实际颜色**出发，插三档「逐步混入终点色」的
 * 过渡档（颜色与不透明度同步走向终点），最后接一小段纯 `endColor` 色带压住容器底边。
 *
 * 位置：三档过渡**均匀铺满剩余空间的前 92%**，纯色带只占最后 8%（相对剩余空间）。
 * 2026-09-19 第二版：用户真机反馈「白得太彻底」——上一版把后三档钉在 55% 锚点，等于
 * 在锚点处就收进纯终点色、此后一路到底边都是平躺的纯色带（占头部高度 12.5%），
 * 肉眼读到的是「渐变提前结束 + 一条白带」。现在改成混色一路走到底边之前（占 23% 屏高），
 * 纯色带压到 2%，观感是渐变自然延伸进列表区。
 *
 * ⚠️ 代价：半屏场景下参数里**最后一档的颜色与 alpha 不生效** —— 这是收敛契约决定的，
 * 不是配置没生效。改参数时看不到最后一档的变化，属预期。
 *
 * @param main 已解析成实际色的 ⑤ 主渐变（`[颜色, alpha][]`）
 * @param offsets 与 `main` 逐项对应的位置 0–1
 * @param endColor 半屏场景的终点色（页面底色）；空串 = 不收敛（全屏场景）
 * @returns null = 不需要收敛（没传终点色、或档位太少构不成渐变）
 */
export const collapseTuneIntoEndColor = (
  main: readonly (readonly [string, number])[],
  offsets: readonly number[],
  endColor: string | undefined
): { stops: readonly (readonly [string, number])[], offsets: readonly number[] } | null => {
  if (!endColor) return null
  const total = Math.min(main.length, offsets.length)
  if (total < MIN_STOPS) return null

  const head = main.slice(0, total - 1)
  const headOffsets = offsets.slice(0, total - 1)
  const previousPos = headOffsets[headOffsets.length - 1] ?? 0
  const [previousColor, previousAlpha] = head[head.length - 1] ?? [endColor, 1]

  /*
    没有剩余空间可匀时（用户把倒数第二档也拖到了底边），**只把最后一档换成终点色**、
    不再插过渡档 —— 插进去只会得到「位置倒退」的序列，而 `LinearGradient` 的 stop
    一旦乱序整条渐变直接失效，比少一档过渡糟糕得多。
  */
  const remaining = 1 - previousPos
  if (remaining <= 0.02) {
    return {
      stops: [...head, [endColor, 1]] as readonly (readonly [string, number])[],
      offsets: [...headOffsets, 1] as readonly number[],
    }
  }

  /*
    过渡用**混色**而不是直接跳到终点色（2026-09-19 用户真机反馈：歌单页从封面渐变到
    列表背景「非常白、很割裂」）。

    根因：播放详情那套参数的重心是给全屏设计的 —— 倒数第二档往往还带着明显的封面色调
    （如 `#F1EFF3@0.85`）、且位置压得很低（0.75），半屏头部只剩 25% 的空间留给收敛，
    两档陡变会让「灰紫 → 纯白」挤在一小段里完成，肉眼就是一条割裂带。

    解法：从倒数第二档的**实际颜色**出发，按比例逐步混入终点色、不透明度同步走向 1 ——
    三档过渡均匀铺满剩余空间的前 92%，只在最后 8% 用不透明终点色压住容器底边。
    颜色解析失败时（fallback `transparent` 之类）parseColor 会返回纯白，混出来仍偏白，
    视觉上等价于提前进入终点色，可接受，不做额外分支。
  */
  const previousRgb = parseColor(previousColor)
  const endRgb = parseColor(endColor)
  const mixWithEnd = (factor: number) => toCssRgb(mixRgb(previousRgb, endRgb, factor))
  const alphaAt = (factor: number) => previousAlpha + (1 - previousAlpha) * factor
  const at = (fraction: number) => previousPos + remaining * fraction

  return {
    stops: [
      ...head,
      [mixWithEnd(0.3), alphaAt(0.3)],
      [mixWithEnd(0.58), alphaAt(0.58)],
      [mixWithEnd(0.82), alphaAt(0.82)],
      [endColor, 1],
      [endColor, 1],
    ] as readonly (readonly [string, number])[],
    /*
      位置：三档过渡均匀铺在剩余空间的前 92%（歌单页 4 档参数实测
      `… → 0.805 → 0.865 → 0.925 → 0.98 → 1`，纯色带只占头部高度 2%）。

      位置序列严格单调不减 —— `LinearGradient` 的 stop 一旦乱序整条渐变直接失效。
    */
    offsets: [...headOffsets, at(0.22), at(0.46), at(0.7), at(0.92), 1] as readonly number[],
  }
}
