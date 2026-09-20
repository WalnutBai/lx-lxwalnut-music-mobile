import { useCallback, useEffect } from 'react'
import { Navigation } from 'react-native-navigation'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
// 歌词页「封面主色」蒙版的过渡进度（运行时，不落盘）—— 滑动过程中 0→1 跟随手指，
// 背景层据此把原色板与封面色板交叉淡入，而不是等翻页停稳后硬切（见该模块顶部注释）
import { lyricMaskFadeProgress } from './lyricMaskFade'
import BgTuneDebugOverlay from './components/BgTuneDebugOverlay'
import PageContent from '@/components/PageContent'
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
        蒙版固定用「封面主色」档，由 `maskStyleFadeProgress` 决定显示多少：
        播放主页 0（用户原色板）、歌词页 1、翻页过程中是中间值。
        以前这里是 `isLyricPage ? 'tint' : undefined` —— 布尔只能在翻页停稳后翻转，
        于是蒙版在那一刻硬切（还伴随整棵渐变 SVG 重建）⇒ 切歌词页「一闪一闪」。
        竖屏分页写进度、横屏不分页（卸载时归零），见 `lyricMaskFade.ts`。
      */
      maskStyleOverride="tint"
      maskStyleFadeProgress={lyricMaskFadeProgress}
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
