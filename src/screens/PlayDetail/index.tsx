import { useCallback, useEffect } from 'react'
import { Navigation } from 'react-native-navigation'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import BgTuneDebugOverlay from './components/BgTuneDebugOverlay'
import PageContent from '@/components/PageContent'
// 液态玻璃的折射源 id：本屏背景层挂这个 nativeID，歌词页那枚浮动播放按钮（`Lyric.tsx`）按它采样。
// ⚠️ 不能复用首页的 `LIQUID_GLASS_SOURCE_ID`：`lookupSource()` 会越过 ReactRootView 爬到 Activity
// 的 DecorView 去找，复用的结果是「找到了首页那份背景、折射出隔壁屏的内容」——看起来有效果，实际是错的
// （见 `LiquidGlassView.java` 的 root 比对与 cross-screen 上报）。
import { PLAY_DETAIL_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import StatusBar from '@/components/common/StatusBar'
import { useSettingValue } from '@/store/setting/hook'
import settingActions from '@/store/setting/action'
import { updateSetting } from '@/core/common'
import { setPlaybackRate } from '@/plugins/player'
import {
  activatePlayDetailProfile,
  beginPlayDetailProfileSync,
  deactivatePlayDetailProfile,
  endPlayDetailProfileSync,
} from '@/core/playDetailProfile'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')
  // 界面调试（可视化拖拽编辑器）开关。放在这里而不是 PageContent：
  // PageContent 是通用背景容器（首页 / 歌手页都在用），调试界面只属于播放详情页。
  const bgTuneDebug = useSettingValue('playDetail.bgTuneDebug')
  /*
    「取色」总闸（`playDetail.bgTint`，默认 true）。

    本页是它**唯一**的消费点：这里决定往 `PageContent` 传什么蒙版覆盖，
    判定侧的前置在 `components/PageContent.tsx:121`（`maskStyleIsTintPreset` 与上 `bgTint`）。
    两处必须成对，缺一处就会出现「关了还在取色」或「开了没取色」。

    为什么开关落在这一层而不是 `bgMaskStyle`：本页无条件传 `maskStyleOverride`，
    `bgMaskStyle` 的值在这里会被整体顶掉、不可观测（`PageContent.tsx:102-104`）。
  */
  const bgTint = useSettingValue('playDetail.bgTint')

  /** 退出调试界面：只关掉这个开关，已调好的参数（`playDetail.bgTune`）原样保留 */
  const closeBgTuneDebug = useCallback(() => {
    updateSetting({ 'playDetail.bgTuneDebug': false })
  }, [])

  // 把当前方向对应档案里的值同步到扁平设置上（播放详情页内部一律读扁平设置）
  const applyProfile = useCallback(() => {
    const activation = activatePlayDetailProfile(style, isHorizontalMode, profiles, componentId)
    beginPlayDetailProfileSync()
    settingActions.updateSetting(activation.settings)
    endPlayDetailProfileSync()
    if (global.lx.playerStatus.isInitialized) {
      void setPlaybackRate(activation.profile.playbackRate).catch(() => {})
    }
  }, [componentId, isHorizontalMode, profiles, style])

  // 旋转或档案变化时重新激活。
  // 注意：这是被动 effect，新方向的首帧会在它之前渲染，
  // 而 useSettingValue 缓存的是上一次的值、要等 configUpdated 通知才刷新，
  // 所以旋转时会有一两帧沿用上一个方向的封面尺寸/圆角等（已知遗留问题，未修）。
  useEffect(() => {
    applyProfile()
  }, [applyProfile])

  // activeProfile 是模块级全局，只在「本页当前可见」期间才该生效：
  // 否则它会一直保留最后一次进入时的方向档案，「设置 → 播放器布局」等
  // 不在播放详情页里的入口也会被写进那个档案（见 playDetailProfile.ts 的注释）。
  //
  // 用 RNN 的 appear / disappear 而不是「卸载时清理」：
  // 本页会被上层页面（歌手 / 专辑 / 相似歌曲）盖住但仍在栈里，
  // 栈里甚至可能同时存在多个播放详情页实例，只按卸载清理会漏掉这些情况。
  // deactivate 带 componentId 归属校验，两个实例的事件乱序也不会互相清掉。
  useEffect(() => {
    const appearSubscription = Navigation.events().registerComponentDidAppearListener(
      ({ componentId: appearedId }) => {
        if (appearedId === componentId) applyProfile()
      }
    )
    const disappearSubscription = Navigation.events().registerComponentDidDisappearListener(
      ({ componentId: disappearedId }) => {
        if (disappearedId === componentId) deactivatePlayDetailProfile(componentId)
      }
    )
    return () => {
      appearSubscription.remove()
      disappearSubscription.remove()
    }
  }, [componentId, applyProfile])

  return (
    // usePlayDetailBgValues：启用播放详情页独立的不透明度 / 模糊度（四套独立配置）。
    // 这是播放详情页唯一的 PageContent（横屏的内层已在 Horizontal/StyleOne|StyleTwo 里去掉），
    // 横竖屏共用同一层背景。
    <PageContent
      allowDynamicBackground
      enableGradientBg
      usePlayDetailBgValues
      /*
        蒙版覆盖：开「取色」→ **整页常驻封面色板**；关 → 原始灰紫色板。

        ⚠️ 2026-10-30 起不再传 `maskStyleFadeProgress`（原先是主页 0 → 歌词页 1 的跟手淡入）。
        原因：不传 fade 时 `lyricMaskFadeEnabled = maskStyleFadeProgress != null && tintMaskEnabled`
        为 false（`components/PlayDetail/components/GradientBackground.tsx:1013`），主渐变取
        `main = tuneTintStops`（`:1106`）—— **播放主页本身就是封面色板，一进页面就看得见**。
        传了 fade 则主渐变恒为未重染的 `tuneMainBase`（灰紫），封面色只出现在歌词页那一层
        （`:1150-1154`，不透明度 = 翻页进度 `:574-585`）⇒ 主页上开关开与不开像素级相同，
        等于没有开关（用户 2026-10-30 反馈「开了没有任何效果」正是这条）。

        代价写清：**主页与歌词页现在同色，翻页不再有变色过渡**（同色无可过渡）。
        换歌时的色板交叉淡出仍在：`baseCrossfade` 走 `gaussianStops`（`:566`、`STOPS_CROSSFADE_MS`
        360ms 见 `:396`），旧色板压在新色板之上淡出。

        关「取色」（`bgTint === false`）传 `'original'` ⇒ `tintMaskEnabled` 为 false
        （`GradientBackground.tsx:998-999`）、`tuneTintStops` 为 null ⇒ 主渐变回落
        `ORIGINAL_TUNE` 灰紫字面色板（`core/bgTune.ts:280-283`），取色整条不消费。

        ⚠️ `Vertical/StyleOne.tsx:95/109/115/120` 仍在写 `lyricMaskFadeProgress`，但本文件
        已不再消费它（横屏更是从不写、恒 0）。留着是为将来恢复「主页→歌词页变色」时不必重建
        那条跟手链路；写的是模块级 `Animated.Value`，不触发 React 重渲染，无帧成本。
        ⚠️ 顺带效果：横屏没有分页 ⇒ 旧写法下 `lyricMaskFadeEnabled` 恒真、主渐变恒为灰紫，
        横屏其实一直看不到取色；去掉 fade 后横屏也走 `tuneTintStops`，横竖屏一致。
      */
      maskStyleOverride={bgTint ? 'tint' : 'original'}
      /*
        液态玻璃折射源：`PageContent` 会**只把背景层**（不是整页）多包一层带 nativeID 的
        `collapsable={false}` 视图，页面内容与玻璃按钮是它的兄弟节点 —— 这正满足原生的三条硬要求：
        ① 源不能是玻璃的祖先（否则 `isAncestorOfSelf` 直接不画）；② 源矩形要覆盖玻璃所在区域
        （背景层是 `absoluteFill`）；③ 源里不能含玻璃自身。
        不挂这一层，歌词页那枚按钮会走原生兜底「只铺 tint 不采样」，看起来是一块纯色玻璃。
      */
      glassSourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID}
    >
      <StatusBar />
      {isHorizontalMode ? (
        <Horizontal key="play-detail-horizontal" componentId={componentId} />
      ) : (
        <Vertical key="play-detail-vertical" componentId={componentId} />
      )}
      {/*
        界面调试（可视化拖拽编辑器）—— 开启后进入一个覆盖全屏的**透明**调试界面：
        能看到每层渐变的分隔线，拖线改阈值百分比、拖虚线框整段平移。
        必须排在最后：它是 PageContent children 的最后一个节点，才压在所有内容之上。
      */}
      {bgTuneDebug ? <BgTuneDebugOverlay onClose={closeBgTuneDebug} /> : null}
    </PageContent>
  )
}
