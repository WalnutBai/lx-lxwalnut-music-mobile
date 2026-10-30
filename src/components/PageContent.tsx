// import { useEffect, useState } from 'react'
import { View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import ImageBackground from '@/components/common/ImageBackground'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import { scaleSizeAbsHR } from '@/utils/pixelRatio'
import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'

import { useBgTune, useSettingValue } from '@/store/setting/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
// 播放详情页「四套独立配置」的读取 hook。PageContent 本来就已经依赖 PlayDetail 子树
// （上面那行 GradientBackground），这里不算引入新的分层依赖。
import { usePlayDetailProfileValue } from '@/screens/PlayDetail/usePlayDetailProfileValue'
interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  /** 允许使用封面渐变背景（落雪风格，仅播放详情页传入；仍受 playDetail.bgStyle 设置控制） */
  enableGradientBg?: boolean
  /**
   * 使用「播放详情页」独立的不透明度 / 模糊度（仅播放详情页传入）。
   * 不传时一律用主题设置里的全局值 —— 主页面等其它页面不受播放详情页的设置影响。
   */
  usePlayDetailBgValues?: boolean
  /**
   * 完全禁用背景（歌手详情页使用）：忽略自定义背景图、动态封面、主题底纹图，
   * 内容层直接铺主题主背景色。页面的视觉背景由页面内部自己绘制（如歌手页的高斯渐变头部）。
   */
  disableBackground?: boolean
  /**
   * 内容层底色（仅 `disableBackground` 时生效）。
   *
   * 歌手 / 专辑详情页自己绘制整块高斯渐变头部，头部末端必须收敛到页面底色 ——
   * 传这个值让「内容层底色」与「头部收敛终点」共用同一个色（见
   * `utils/hooks/useDetailPageBaseColor`）：交接处零色差，且底色不再是大片纯白。
   *
   * 不传时沿用 `c-main-background` 的原行为。
   */
  contentBackgroundColor?: string
  /**
   * 覆盖「模糊渐变」档的蒙版预设（不传 = 沿用用户设置 `playDetail.bgMaskStyle`）。
   *
   * 目前只有播放详情页在用：竖屏固定传 `tint`（封面主色，底部加深），
   * 由下面的 `maskStyleFadeProgress` 决定**这个覆盖能显示多少** —— 播放主页是 0（用户原色板）、
   * 歌词页是 1、翻页过程中是中间值。
   * 走覆盖而不是改设置项，是为了不把切页动作写进用户的持久化配置
   * （见 `screens/PlayDetail/lyricMaskFade.ts`）。
   *
   * ⚠️ 用户自己就选了封面主色档（`tint` / `tintBlur`）时覆盖整条失效：两页本来同色，
   * 不需要过渡，否则主页反而会被换回原色板。
   */
  maskStyleOverride?: LX.AppSetting['playDetail.bgMaskStyle']
  /**
   * 蒙版覆盖的过渡进度（0 = 用户原色板，1 = 覆盖档位）。
   *
   * 背景层据此把「原色板」与「覆盖档色板」分成两层叠着画、只动上层不透明度 ——
   * 原因是渐变 SVG 的 id 参与色板 hash、id 又是 React key，色板一变整棵 `<Svg>` 会被
   * 卸载重建，中间至少一帧没有蒙版（就是切歌词页时那个「闪」）。见 `lyricMaskFade.ts`。
   */
  maskStyleFadeProgress?: Animated.Value
  /**
   * 折射源标记（液态玻璃用）：传入后，背景层会被多包一层 `nativeID` 视图，
   * 供 `LiquidGlass` 的 `sourceNativeId` 采样。**不传时渲染树与改动前完全相同。**
   * 目前只有播放详情页传（歌词页浮动按钮那枚玻璃）。首页的「整页背景玻璃」
   * 已于 2026-10-30 删除，首页不再传这个 prop。
   */
  glassSourceNativeId?: string
}

// const BLUR_RADIUS = Math.max(scaleSizeAbsHR(18), 10)

export default ({
  children,
  allowDynamicBackground = false,
  enableGradientBg = false,
  usePlayDetailBgValues = false,
  disableBackground = false,
  contentBackgroundColor,
  maskStyleOverride,
  maskStyleFadeProgress,
  glassSourceNativeId,
}: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = disableBackground
    ? null
    : customBgPicPath || (allowDynamicBackground || dynamicBgGlobal ? dynamicPic : null)
  const globalPicOpacity = useSettingValue('theme.picOpacity')
  const globalBlur = useSettingValue('theme.blur')
  const bgStyle = useSettingValue('playDetail.bgStyle')
  // 「模糊渐变」档的蒙版预设（原始 / 封面主色 / 加强模糊 / 两者）。只在播放详情页的
  // 渐变分支被消费；其它页面用 ImageBackground，不受影响。
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  /*
    「取色」总闸（`playDetail.bgTint`）。**只作前置门**，不引入第二条渲染链。

    为什么不写进 `bgMaskStyle`：播放页恒传 `maskStyleOverride="tint"`（`screens/PlayDetail/index.tsx:101`），
    下面的判定会把 `bgMaskStyle` 整体挡回去，于是它在播放页没有可观测效果（详见
    `types/app_setting.d.ts` 该键的注释）。

    为什么这个前置是必需的（关不彻底）：`bgTint === false` 时若还按 `bgMaskStyle` 判，
    历史上在弹窗里选过「封面主色」的人（存储值 `'tint'`）会命中下面这条，`maskStyleOverrideApplies`
    变 false ⇒ 播放页传下来的 `'original'` 被丢弃、仍按 `'tint'` 渲染 ⇒ 关了开关还在取色。
    加上前置后：关 = 覆盖无条件生效（`'original'`），开 = 与今天逐帧一致（覆盖成 `'tint'` + 淡入进度）。

    ⚠️ 本文件被首页 / 歌单 / 专辑 / 歌手 / 播放列表 / 动作面板 / 抽屉复用，但 `maskStyleOverride`
    **只有播放详情页传**（全仓仅 `PlayDetail/index.tsx:101` 一处），所以这条前置的变化面
    仅限播放页，其余页面读到的 `maskStyleIsTintPreset` 仍由 `bgMaskStyle` 决定、行为不变。
  */
  const bgTint = useSettingValue('playDetail.bgTint')
  /*
    歌词页的运行时覆盖（封面主色）。两种档位本身就以封面主色为底（`tint` / `tintBlur`），
    覆盖等于没覆盖 —— 此时整条覆盖与过渡都失效，避免把主页也换成原始色板。
    取色总闸关掉时（`bgTint === false`）整条压制失效，覆盖必须无条件生效，见上。
  */
  const maskStyleIsTintPreset = bgTint && (bgMaskStyle === 'tint' || bgMaskStyle === 'tintBlur')
  const maskStyleOverrideApplies = maskStyleOverride != null && !maskStyleIsTintPreset
  const maskStyle = maskStyleOverrideApplies ? maskStyleOverride : bgMaskStyle
  /*
    过渡进度只在「覆盖真的生效」时下传：背景层据此把原色板与覆盖色板分成两层交叉淡入，
    而不是靠换色板触发整棵渐变 SVG 重建（那样每换一次就闪一帧，见 `lyricMaskFade.ts`）。
  */
  const maskStyleFade = maskStyleOverrideApplies ? maskStyleFadeProgress : undefined
  // 参数调试（动态模板）：全局设置，开启后接管「模糊渐变」档的整条渲染链。
  // 与 bgMaskStyle 同类（全局、不参与四套独立配置）；用 useBgTune 而不是裸 useSettingValue ——
  // 它多一层版本校验，保证拿到的永远是当前代码版本的默认模糊界面参数（见 core/bgTune.ts 的 BG_TUNE_REV）。
  const bgTune = useBgTune()
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  // 播放详情页独立的背景调节（样式一/二 × 横竖屏 四套）。
  // 用 usePlayDetailProfileValue 而不是 useSettingValue：前者在渲染期直接读「当前方向」的
  // 档案，旋转后首帧就是新方向的值，不会先闪一帧上一个方向的不透明度/模糊度。
  const pdBgFollowGlobal = usePlayDetailProfileValue('playDetail.bgFollowGlobal')
  const pdBgPicOpacity = usePlayDetailProfileValue('playDetail.bgPicOpacity')
  const pdBgBlur = usePlayDetailProfileValue('playDetail.bgBlur')
  // 只有「播放详情页 + 用户关掉了跟随全局」才用独立值；否则（主页面 / 跟随全局）用全局值。
  const useIndependentBg = usePlayDetailBgValues && !pdBgFollowGlobal
  const picOpacity = useIndependentBg ? pdBgPicOpacity : globalPicOpacity
  const blur = useIndependentBg ? pdBgBlur : globalBlur

  // const BLUR_RADIUS = Math.max(scaleSizeAbsHR(blur), 10)
  const BLUR_RADIUS = blur
  // 模糊渐变分支独立于新增的两个滑块，始终用全局模糊值（不受「跟随全局」开关影响）
  const GRADIENT_BLUR_RADIUS = globalBlur
  // gradient 保留原有封面渐变；trueGaussianGradient 使用同一条
  // LE 式 RenderNode/RenderEffect 渲染链路，只增强真实高斯模糊，不额外压暗背景。
  const isTrueGaussianStyle = bgStyle === 'trueGaussianGradient'
  /*
    「背景风格」这一项只存在于播放详情页 —— 首页只有它自己的 `enableHomeGradient`
    （`dynamicBg && dynamicBgGlobal`），根本没有 bgStyle 这个概念，所以 bgStyle 门控
    **只对传了 `usePlayDetailBgValues` 的页面生效**：

    - 停在「模糊渐变」→ 进 GradientBackground（参数化真高斯链）；
    - 停在「全局背景图」→ 进下面的 ImageBackground（自定义背景图 / 动态封面 / 主题背景图，
      叠加全局或播放详情页独立的模糊度与不透明度）。

    ⚠️ 2026-09-19 修复回归：`10908e9`（「简化首页渐变启用逻辑，移除冗余的 bgStyle 判断」）
    把这段判断整段删掉了 —— 本意是修首页渐变（当时首页确实被 bgStyle 误挡），
    副作用却是播放详情页无论选哪一档都进 GradientBackground，「全局背景图」于是渲染成
    一块近白板（tune 的底色是 #FFFFFF、主渐变末档 0.95 白），功能彻底失去意义。
    修法 = 只对「有背景风格设置的页面」恢复门控，首页维持 10908e9 之后的行为。

    ⚠️ 原 `tuneTakesOverGradient` / `coverColorMaskTakesOverGradient` 两个变量已于同日删除：
    它们的作用是让「开启参数调试」或「封面主色 / 参考蒙版」把播放详情页**顶进**渐变链，
    但 `bgTune.enabled` 默认为 true，留着就等于「全局背景图」档永远被顶回渐变 —— 与上面这条
    门控直接冲突。结论：参数调试只在「模糊渐变」档内生效，不能改变档位本身走哪条链。
  */
  const pageHasBgStyleSetting = usePlayDetailBgValues
  const gradientEnabled =
    enableGradientBg && typeof pic === 'string' && (!pageHasBgStyleSetting || isTrueGaussianStyle)
  const trueGaussianGradientEnabled = gradientEnabled
  /*
    「主题模糊渐变」（`theme.gradientBg`）—— 与上一条是**同一个渲染链、不同图源**：
    这里送进去的是**当前主题的背景图**（而非歌曲封面），出来的同样是真高斯模糊 + 自上而下的渐变蒙版。

    ⚠️ 播放详情页是唯一额外门控的消费点：它停在「模糊渐变」档（`bgStyle === 'trueGaussianGradient'`）
    时仍走自己的**封面**渐变；其余档位才跟随主题（`!pic` 表示当前没有封面可渐变，同样落到主题）。
    其它页面没有 bgStyle 设置，所以不能用 `isTrueGaussianStyle` 直接拦 —— 那会把所有普通页面一起拦掉
    （该档位现在是软件默认值，见 config/defaultSetting.ts）。
    与 `theme.dynamicBgGlobal` 的互斥由设置项保证（二选一）。
  */
  const themeGradientPic = useThemeGradientBg()
  const themeGradientEnabled =
    !!themeGradientPic &&
    !disableBackground &&
    (!pageHasBgStyleSetting || !isTrueGaussianStyle || !pic)

  const contentComponent = useMemo(() => {
    // 主题背景图片处理：与 CustomBg 完全一致的加载方式
    // 根据屏幕方向选择对应背景图，缺省互备（横屏无图用竖屏，反之亦然）
    const isLandscape = windowSize.width > windowSize.height
    const portraitBg = theme['bg-image']
    const landscapeBg = theme['bg-image-landscape']
    const themeBg = disableBackground
      ? null
      : isLandscape
        ? landscapeBg || portraitBg
        : portraitBg || landscapeBg
    // 内置主题自带的底纹图是 require() 资源（number），自定义主题的用户背景图是 file:// 字符串。
    // 只有「播放页动态封面」或「自定义主题背景图」才进入图片直出模式（内容层不铺主背景色）；
    // 内置主题的底纹图必须保留 c-main-background 半透明蒙版，否则暗色主题（如黑灯瞎火）会明显变亮。
    const isUserBg = !disableBackground && typeof themeBg === 'string'
    // 暗色蒙版开关：自定义主题暗色变体可关闭蒙版让背景图直出；默认开启（字段非 'false'）
    const darkMaskEnabled = theme['enable-dark-mask'] === 'true'
    const hasBg = disableBackground
      ? false
      : !!pic || (isUserBg && !darkMaskEnabled) || themeGradientEnabled
    // 如果是字符串 URI，包装为 { uri, headers } 格式（与 CustomBg 一致）
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource

    // 背景层抽成变量：只有 `glassSourceNativeId` 传入时才多包一层折射源，其他页面渲染树零变化
    const bgLayer =
      gradientEnabled && pic ? (
        <GradientBackground
          instanceId="play-detail-main"
          pic={pic}
          blur={GRADIENT_BLUR_RADIUS}
          /*
               ⚠️ 不能按 GRADIENT_BLUR_RADIUS > 0 门控（9734a18 踩过）：
               真高斯链的模糊量不来自 theme.blur —— 参数调试档（默认开启）用自己的 tune.blur，
               非 tune 路径也有 GAUSSIAN_MIN_BLUR=16 的设计下限（该档位本身就是「真高斯模糊」模式，
               不做成不模糊）。门控会在 theme.blur=0 时把整条链打回 ImageBackground(blurRadius=0)，
               参数调试同时失效，模糊彻底丢失。 */
          trueGaussian={trueGaussianGradientEnabled}
          maskStyle={maskStyle}
          maskStyleFadeProgress={maskStyleFade}
          tune={bgTune}
          forceRenderScript={forceRenderScript}
        />
      ) : themeGradientEnabled && themeGradientPic ? (
        <GradientBackground
          instanceId="theme-gradient-main"
          pic={themeGradientPic}
          /*
              歌词页「封面主色」：这一层铺的是主题背景图，但蒙版要染的是**当前歌曲封面**的主色
              —— 底图换了、取色源不能跟着换，否则染出来的是主题图自己的颜色，
              与播放详情页那套「随歌变色」对不上（见 GradientBackground 的 `palettePic`）。
              没有封面时（主页 / 未播放）不传，回落成按主题背景图自己取色。
            */
          palettePic={typeof pic === 'string' ? pic : undefined}
          blur={GRADIENT_BLUR_RADIUS}
          // 同上：不能用 theme.blur 门控真高斯链（会连带关掉参数调试与 MIN_BLUR 下限）
          trueGaussian
          maskStyle={maskStyle}
          maskStyleFadeProgress={maskStyleFade}
          tune={bgTune}
          forceRenderScript={forceRenderScript}
        />
      ) : disableBackground ? null : (
        <ImageBackground
          style={{
            ...StyleSheet.absoluteFillObject,
            backgroundColor: theme['c-content-background'],
          }}
          source={bgSource}
          resizeMode="cover"
          blurRadius={bgSource ? BLUR_RADIUS : undefined}
        >
          {hasBg ? (
            <View
              style={{
                flex: 1,
                flexDirection: 'column',
                backgroundColor: theme['c-content-background'],
                // 不透明度值域 0–100（每档 1 = 1%）：全局值与播放详情页独立值同域。
                opacity: picOpacity / 100,
              }}
            ></View>
          ) : null}
        </ImageBackground>
      )

    return (
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {glassSourceNativeId == null || bgLayer == null ? (
          bgLayer
        ) : (
          <View
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            nativeID={glassSourceNativeId}
            collapsable={false}
          >
            {bgLayer}
          </View>
        )}
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            backgroundColor: hasBg
              ? undefined
              : (contentBackgroundColor ?? theme['c-main-background']),
          }}
        >
          {children}
        </View>
      </View>
    )
  }, [
    children,
    pic,
    theme,
    bgStyle,
    maskStyle,
    maskStyleFade,
    bgTune,
    trueGaussianGradientEnabled,
    windowSize.height,
    windowSize.width,
    BLUR_RADIUS,
    GRADIENT_BLUR_RADIUS,
    picOpacity,
    gradientEnabled,
    themeGradientPic,
    themeGradientEnabled,
    disableBackground,
    contentBackgroundColor,
    // 折射源 id 参与渲染结构（决定要不要多包那层 nativeID 视图），必须在依赖里：
    // 漏了它只会停在首帧取值——播放详情页传的是常量所以看不出问题，但别人一旦改成运行期可变就会静默不更新。
    glassSourceNativeId,
  ])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
