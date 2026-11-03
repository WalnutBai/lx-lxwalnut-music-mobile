import { ImageBackground, View, StyleSheet, Animated } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import themeState from '@/store/theme/state'
import { useWindowSize } from '@/utils/hooks'
import { useMemo } from 'react'
import PageBackground from '@/components/common/PageBackground'

import { defaultHeaders } from './common/Image'
import SizeView from './SizeView'
import { useBgPic } from '@/store/common/hook'

import { useBgTune, useSettingValue } from '@/store/setting/hook'
// 暗色蒙版色值：与主题编辑器预览共用同一个常量（见 `src/theme/index.js`）
import { DARK_MASK_COLOR } from '@/theme'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import MusicFreeBackground from '@/screens/PlayDetail/components/MusicFreeBackground'
import {
  coverBlurLayerOpacity,
  immersiveLayerOpacity,
} from '@/screens/PlayDetail/immersiveCoverFade'

interface Props {
  children: React.ReactNode
  allowDynamicBackground?: boolean
  enableGradientBg?: boolean
  forceDynamicBg?: boolean
  usePlayDetailBgValues?: boolean
  disableBackground?: boolean
  contentBackgroundColor?: string
  maskStyleOverride?: LX.AppSetting['playDetail.bgMaskStyle']
  maskStyleFadeProgress?: Animated.Value
  glassSourceNativeId?: string
  plainBlurBackground?: boolean
  /**
   * 转场退出中（对齐上游 `musicDetail/index.tsx:33` 的 `isExiting`）：
   * 只保留最便宜的背景层 —— 撤掉真高斯 + 沉浸封面（两张 MaskedView + 两张 50px 模糊图），
   * 让 pop 动画轻装跑，返回后再恢复。
   */
  simplifyBackground?: boolean
}

export default ({
  children,
  allowDynamicBackground = false,
  enableGradientBg = false,
  forceDynamicBg = false,
  usePlayDetailBgValues = false,
  disableBackground = false,
  contentBackgroundColor,
  maskStyleOverride,
  maskStyleFadeProgress,
  glassSourceNativeId,
  plainBlurBackground = false,
  simplifyBackground = false,
}: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()
  const dynamicPic = useBgPic()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const pic = disableBackground
    ? null
    : plainBlurBackground
      ? (dynamicBgGlobal ? dynamicPic : null) || customBgPicPath || null
      : (allowDynamicBackground && forceDynamicBg ? dynamicPic : null) ||
        (dynamicBgGlobal ? dynamicPic : null) ||
        customBgPicPath ||
        (allowDynamicBackground ? dynamicPic : null)

  /*
    ⚠️ 2026-11-02 修：这里以前读的是 `theme['bg-opacity']` / `theme['bg-blur']`（**主题 extInfo**
    里那套值，来自 `theme/themes/index.ts` 的 `toNum(theme.config.extInfo['bg-blur'], 20)`）。

    而设置页「全局背景模糊」「背景不透明度」两根滑杆写的是 **app 设置** 的
    `theme.blur` / `theme.picOpacity`（见 `settings/Theme/Blur.tsx` / `PicOpacity.tsx`）。
    两边根本不是同一个键 —— 所以那两根滑杆一直是死的（数值恰好都等于主题默认的 20/60，
    所以拖了看不出来；一旦改了默认值就露馅）。

    现在：app 设置优先，主题 extInfo 只做兜底。
  */
  /*
    ⚠️ 2026-11-03 真凶找到了：这里还在读**两个 app 设置**做优先值：

      const settingPicOpacity = useSettingValue('theme.picOpacity')
      const settingBlur = useSettingValue('theme.blur')
      const themePicOpacity = typeof settingPicOpacity === 'number'
        ? settingPicOpacity            // ← 几乎永远是 true（设置里有默认值 60 / 20）
        : theme['bg-opacity']

    而「全局背景不透明度 / 全局背景模糊」这两根滑杆**早就从设置页删掉了**，
    设备上留着的是它们当年最后存下的值（你这台是 0 模糊 / 100 透明）。
    于是主题里拖到 26 / 83 永远读不到 —— 难怪"改完完全没效果"。

    现在：**只用主题里的值**（`bg-blur` / `bg-opacity`），与侧栏 / 播放列表 / 详情页统一。
  */
  const themePicOpacity = theme['bg-opacity']
  const themeBlur = theme['bg-blur']
  /*
    暗色模式：蒙版常驻（2026-11-03 用户要求删掉主题里的开关）。
    判据与 `getTheme()` 同源：跟随系统 → 系统亮暗；否则 → 设置里的暗色开关。

    ⚠️ 这行**不要**改成一个新导出的 hook（`useIsDarkMode` 之类）：
    Metro 增量缓存里若留着旧版 `store/theme/hook`，调用方拿到的是 `undefined`，
    整屏直接红屏报 "xxx is not a function"（2026-11-03 实际踩过）。
    这里只用早就在用的 `useSettingValue` + `themeState`（`useTheme()` 已经保证
    theme 更新时会重渲染）。
  */
  const isAutoTheme = useSettingValue('common.isAutoTheme')
  const isDarkThemeSetting = useSettingValue('common.isDarkTheme')
  const isDarkMode = isAutoTheme ? themeState.shouldUseDarkColors : isDarkThemeSetting
  const bgMaskStyle = useSettingValue('playDetail.bgMaskStyle')
  const maskStyleIsTintPreset = bgMaskStyle === 'tint' || bgMaskStyle === 'tintBlur'
  const maskStyleOverrideApplies = maskStyleOverride != null && !maskStyleIsTintPreset
  const maskStyle = maskStyleOverrideApplies ? maskStyleOverride : bgMaskStyle
  const maskStyleFade = maskStyleOverrideApplies ? maskStyleFadeProgress : undefined
  const bgTune = useBgTune()

  const picOpacity = themePicOpacity
  const blur = themeBlur

  /*
    样式三的副背景（真高斯 GradientBackground）按需挂载。
    它平时被 MusicFree 不透明黑底整块盖住、完全看不见，但 RenderEffect 每帧都在算；
    页面推入时 RNN 把整个 content 平移，这一层会被迫跟着每帧重算 → 转场卡。
    只有用户真的翻到歌词页 / 信息页（沉浸层开始淡出）才挂，见 immersiveCoverFade.ts。
  */
  const BLUR_RADIUS = blur
  const GRADIENT_BLUR_RADIUS = themeBlur
  const pageHasBgStyleSetting = usePlayDetailBgValues && !plainBlurBackground
  const gradientEnabled =
    pageHasBgStyleSetting && enableGradientBg && typeof pic === 'string' && forceDynamicBg
  const trueGaussianGradientEnabled = gradientEnabled
  // 「主题模糊渐变」已于 2026-11-03 删除：模糊度 / 透明度统一跟随主题，不再有这条独立渲染链

  const contentComponent = useMemo(() => {
    const isLandscape = windowSize.width > windowSize.height
    const portraitBg = theme['bg-image']
    const landscapeBg = theme['bg-image-landscape']
    const themeBg = disableBackground
      ? null
      : isLandscape
        ? landscapeBg || portraitBg
        : portraitBg || landscapeBg
    const isUserBg = !disableBackground && typeof themeBg === 'string'
    /*
      ⚠️ 2026-11-03 修「预设主题的壁纸异常 / 像坏了」：
      `isUserBg` 只认**字符串**（用户导入的图）。预设主题走 `BG_IMAGES` 解析成
      `require()` 资源，类型是 **number** → 这里被当成"没有壁纸" ⇒ `hasBg = false`
      ⇒ 图片被按 **opacity 1** 满血铺（主题里的透明度完全失效），
      再叠上主题模糊，画面就糊成一片、看着像坏掉。
      判据改成「有没有壁纸」而不是「壁纸是不是字符串」。
    */
    const hasThemeBg = !disableBackground && themeBg != null
    /*
      ⚠️ 2026-11-03 「切换暗色主题时先灰后黑、两段变化」。
      上一版把暗色蒙版改成**只要暗色就常驻**（0.45 黑压满整屏），
      于是切到暗色的瞬间，主题颜色还没换、蒙版先盖上来 → 先是一层"说不清颜色"的灰，
      接着深色配置生效 → 再叠同一层 → 直接黑成一块。
      恢复成**按主题开关**：只有主题里开了 `enable-dark-mask` 才画（亮度上限 0.28），
      与「编辑主题 → 暗色 → 添加暗色蒙版」那个开关一一对应。
    */
    const darkMaskRaw =
      (theme as unknown as Record<string, string | boolean | undefined>)['enable-dark-mask'] ??
      (
        theme as unknown as {
          darkConfig?: { extInfo?: Record<string, string | undefined> }
        }
      ).darkConfig?.extInfo?.['enable-dark-mask']
    const darkMaskEnabled = darkMaskRaw === 'true' || darkMaskRaw === true
    const hasBg = disableBackground
      ? false
      : plainBlurBackground
        ? true
        : !!pic || (hasThemeBg && !darkMaskEnabled)
    const themeBgSource = isUserBg ? { uri: themeBg as string, headers: defaultHeaders } : themeBg
    const bgSource = pic ? { uri: pic, headers: defaultHeaders } : themeBgSource
    /**
     * 当前图源是不是**预设主题内置图**（`require()` → number）。
     * 只有这一类"原样铺 + 蒙版"；其它图源一律吃主题的模糊度/透明度。
     */
    const isPresetThemeBg = typeof bgSource === 'number'
    /*
      诊断日志（用户要求：出问题先打参数，不要再靠猜）。
      过滤 `[页面背景]` 即可看到：图源是什么、有没有图、模糊/透明度读到了多少、
      底色是什么、以及最终走的是哪一支渲染。
    */
    console.log('[页面背景]', {
      图源: isPresetThemeBg
        ? '预设主题内置图(require)'
        : bgSource == null
          ? '无(null)'
          : typeof bgSource === 'string'
            ? bgSource
            : ((bgSource as { uri?: string } | undefined)?.uri ?? bgSource),
      有无图: bgSource != null,
      预设: isPresetThemeBg,
      暗色蒙版: darkMaskEnabled ? '常驻(暗色模式)' : '关(亮色模式)',
      暗色模式: isDarkMode,
      主题isDark: theme.isDark,
      透明度: picOpacity,
      模糊: BLUR_RADIUS,
      页面底色: theme['c-content-background'],
      应用底色: theme['c-app-background'] ?? '(未设置)',
      页面底压平: theme['c-page-base'],
      分支:
        forceDynamicBg && typeof pic === 'string'
          ? '播放页封面渐变'
          : gradientEnabled && pic
            ? '封面渐变'
            : disableBackground
              ? '禁用背景'
              : 'ImageBackground(图)',
    })

    /*
      播放详情页的背景 = **上游 MusicFree `musicDetail/components/background.tsx` 的原样结构**：

        黑底 + `blurRadius={50}` 的封面铺满（这一层**永远在**，就是歌词页 / 信息页的背景）
        + 沉浸封面（0.82H 模糊 + 0.62H 清晰，两张 MaskedView）—— 只在播放主页显示，
        翻到歌词 / 信息页时随 `immersiveLayerOpacity` 淡出，露出下面那层模糊封面。

      上游翻页时也只淡出沉浸部分，模糊底从不换成主题壁纸 —— 页面背景始终是"这首歌的封面"。
      所以这里画两份 `MusicFreeBackground`：
        下层 `showImmersiveCover={false}`：只有黑底 + 模糊封面，常驻；
        上层 `showImmersiveCover`：完整沉浸构图，套 `immersiveLayerOpacity` 淡出。
      上层淡到 0 后，画面 = 下层 = 上游非沉浸状态的观感。
    */
    const bgLayer =
      forceDynamicBg && !plainBlurBackground && typeof pic === 'string' ? (
        <>
          {/*
            底层：黑底 + **当前封面**，模糊半径 = 主题「编辑主题 → 模糊度」（`bg-blur`，本主题 30），
            不透明度 = 主题「透明度」。就是「编辑主题」预览里那套普通模糊，只是图源是封面。
            只在歌词页 / 信息页显示（播放主页由上面的沉浸构图负责，两者互斥，不会叠成死黑）。
          */}
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { opacity: coverBlurLayerOpacity }]}
          >
            <PageBackground
              source={{ uri: pic, headers: defaultHeaders }}
              blur={themeBlur}
              opacity={Math.min(1, Math.max(0.4, picOpacity / 100))}
              backgroundColor="#000"
            />
          </Animated.View>
          {/* 上层：沉浸封面（0.82H 模糊 + 0.62H 清晰），播放主页显示，翻页淡出 */}
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: immersiveLayerOpacity }]}>
            <MusicFreeBackground pic={pic} immersiveCoverEnabled showImmersiveCover />
          </Animated.View>
        </>
      ) : gradientEnabled && pic ? (
        <GradientBackground
          instanceId="play-detail-main"
          pic={pic}
          blur={GRADIENT_BLUR_RADIUS}
          trueGaussian={trueGaussianGradientEnabled}
          maskStyle={maskStyle}
          maskStyleFadeProgress={maskStyleFade}
          tune={bgTune}
        />
      ) : disableBackground ? null : (
        /*
          ⚠️ 2026-11-03 对齐上游/旧实现的**两条铁律**（用户连报「预设主题显示不完整 / 糊」）：

          1. **尺寸必须钉死成窗口大小**（`width/height = windowSize`），不能用
             `StyleSheet.absoluteFill` —— 后者依赖父容器的确定高度，页面一被键盘、
             底部安全区或弹层挤压，背景就只画一部分，屏幕下半截露出窗口底色
             （用户截图里那块白色断层）。
          2. **预设主题（`theme['bg-image']`）不模糊、不透明度调暗**：
             上游是 `blurRadius={pic ? BLUR_RADIUS : undefined}`，
             只有「自定义背景图 / 动态封面」才吃模糊与透明度。
             我们之前给所有图源都套了主题模糊 → 自带壁纸的主题糊成一坨。
        */
        /*
          ✅ 2026-11-03 统一口径（反复修的就是这里）：

          图源分两类，**处理方式不同**：
            A. 预设主题自带图（`require()` → number）：原样铺 + 上面盖 `c-main-background`
               蒙版（把图"洗淡"，字才压得住）—— 这就是原项目的效果；
            B. 其它（用户主题里的壁纸 / 设置里的自定义背景 / 动态封面）：
               吃主题的「模糊度 / 透明度」——`blurRadius = bg-blur`，
               `opacity = bg-opacity / 100`，**不盖蒙版**。

          ⚠️ 之前用 `typeof pic === 'string'` 判断，而 `pic` 只含"设置里的自定义图 / 封面"，
          用户在**编辑主题**里换的壁纸（存在主题 `bg-image` 里）永远落不到 B 类 ——
          所以「调完模糊度 / 透明度 → 点完成 → 整个界面没任何效果」。
          判据必须是**当前实际图源**（`bgSource`）的类型。

          ⚠️ 另外：`bgSource` 为空时**不要渲染 ImageBackground**（RN 会报
          `Image source "null" doesn't exist`，截图里那条红条就是它）。
        */
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            height: windowSize.height,
            width: windowSize.width,
            /*
              ⚠️ 2026-11-03 「切换暗色时先是说不黑不白的一层、再彻底变废」。
              底色原来用 `c-content-background`，而主题的**亮/暗两份配置**里这个值可能
              一个是浅色半透明、一个是深色 —— 在切换的中间帧上就会先出现一层"灰纱"
              （浅色那份压在白窗口上），下一帧再换成深色。
              改用 `c-root-background`（窗口/根底，本身已按亮暗算好且不透明），
              切换过程中只有一档颜色，不会出现"灰 → 黑"两段。
            */
            backgroundColor: theme['c-root-background'],
          }}
        >
          {bgSource == null ? null : (
            <ImageBackground
              style={{ flex: 1 }}
              source={bgSource}
              resizeMode="cover"
              blurRadius={isPresetThemeBg ? undefined : BLUR_RADIUS}
            >
              {isPresetThemeBg ? null : (
                /*
                  ⚠️ 2026-11-03 「主界面白屏，只有这一个主题」的真凶就在这一行。

                  原来写的是 `opacity: picOpacity / 100` —— 而 `bg-opacity` 的语义是
                  **背景图的不透明度**（100 = 图完全可见）。所以「透明度 100」时这一层
                  反而是 **opacity 1 的整屏不透明色**，把图整个盖住：
                  你这套主题的 `c-content-background` 恰好是 **#FFFFFF**，
                  于是整页变成纯白（截图三）。其它主题的页面底是半透明黑，
                  盖上去只是"暗"，所以看不出来 —— 这就是"只有这一个主题有 bug"。

                  正确关系是**取反**：图的不透明度 x → 覆盖层浓度 1 - x。
                    透明度 100 → 覆盖 0   → 图完全可见
                    透明度  30 → 覆盖 0.7 → 图很淡
                */
                <View
                  style={{
                    flex: 1,
                    backgroundColor: theme['c-content-background'],
                    opacity: 1 - picOpacity / 100,
                  }}
                />
              )}
            </ImageBackground>
          )}
          {/*
            ⚠️ 2026-11-03 「开了暗色蒙版，只有预览里有，界面上没有」。
            两个原因：
              ① 它原来**只参与 `hasBg` 判断**，压根没画过这一层；
              ② 我上一版补的这层写在 `<ImageBackground>` **前面**，
                 在 RN 里后渲染的兄弟节点在上层 → 立刻被壁纸盖住，等于没有。
            位置必须在**图之后**（内容之前）：只压背景，不影响文字。
          */}
          {darkMaskEnabled ? (
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.28)' }]}
            />
          ) : null}
        </View>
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
        {/*
          ✅ 「蒙版层」——就是这一层（原项目 `PageContent.tsx:76-84`）：

            <View style={{ flex:1, flexDirection:'column',
                           backgroundColor: pic ? undefined : theme['c-main-background'] }}>

          语义：
            · 有 `pic`（自定义背景图 / 动态封面）→ 透明，压暗由图内那层 `opacity` 负责；
            · **没有 `pic`（预设主题自带壁纸）→ 铺 `c-main-background`**，
              这层通常是半透明的白/深色，正好把壁纸"洗淡"，字才压得住。

          ⚠️ 2026-11-03 用户：「自带壁纸的主题没有蒙版层，亮到看不清字」。
          我前面把它改成了 `hasBg ? undefined : …` —— 而预设主题因为有 `bg-image`，
          `hasBg` 恒为 true，于是**蒙版永远不画**，壁纸原样铺满、白字全糊。
          现在恢复原判据：只看 `pic`。
        */}
        <View
          style={{
            flex: 1,
            flexDirection: 'column',
            /*
              蒙版层：**只有预设主题内置图**才铺（把它"洗淡"，深色字压得住）。
              用户自己的壁纸 / 自定义图 / 动态封面走"图 × 透明度"，不再叠这层，
              否则会和透明度重复压暗（图变死黑）。
              判据与背景图那支保持一致（`isPresetThemeBg`），不再用 `pic`。
            */
            backgroundColor: isPresetThemeBg
              ? (contentBackgroundColor ?? theme['c-main-background'])
              : undefined,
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
    maskStyle,
    maskStyleFade,
    bgTune,
    forceDynamicBg,
    trueGaussianGradientEnabled,
    windowSize.height,
    windowSize.width,
    BLUR_RADIUS,
    GRADIENT_BLUR_RADIUS,
    picOpacity,
    gradientEnabled,
    disableBackground,
    plainBlurBackground,
    contentBackgroundColor,
    glassSourceNativeId,
    isDarkMode,
  ])

  return (
    <>
      <SizeView />
      {contentComponent}
    </>
  )
}
