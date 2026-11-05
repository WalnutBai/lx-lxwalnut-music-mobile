import { useCallback, useEffect, useState } from 'react'
import { Dimensions, StyleSheet, View } from 'react-native'
import { Navigation } from 'react-native-navigation'
import useOrientation from '@/hooks/useOrientation'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import BgTuneDebugOverlay from './components/BgTuneDebugOverlay'
import EqualizerPopup from './components/EqualizerPopup'
import PageContent from '@/components/PageContent'
import { OverlayHostProvider } from '@/components/common/OverlayHost'
import { PLAY_DETAIL_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import StatusBar from '@/components/common/StatusBar'
import { lyricMaskFadeProgress } from './lyricMaskFade'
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
import usePlainBlurBackground from './usePlainBlurBackground'
import { windowSizeTools } from '@/utils/windowSizeTools'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useOrientation() === 'horizontal'
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')
  const bgTuneDebug = useSettingValue('playDetail.bgTuneDebug')
  const bgDynamic = useSettingValue('playDetail.bgDynamic' as keyof LX.AppSetting) as
    | boolean
    | undefined
  const plainBlurBackground = usePlainBlurBackground()
  const forceDynamicBg = bgDynamic !== false && !plainBlurBackground

  /*
    两棵方向子树「用到才挂、挂上不再卸」。

    两个方向都常驻能保证旋转时零重建，但进页面就要把两棵树（两套 Player、两套封面图、
    两套歌词列表）全渲染一遍 —— 这就是进播放详情页卡的主要原因。
    所以初始只挂当前方向那一棵；第一次旋转时再补挂另一棵，之后两边都在。
    进入慢 → 只在进页面时付一棵树的成本；旋转慢 → 第一次旋转付第二棵树的成本，之后都免费。
  */
  const [mountedDirs, setMountedDirs] = useState(() => ({
    vertical: !isHorizontalMode,
    horizontal: isHorizontalMode,
  }))
  useEffect(() => {
    setMountedDirs((prev) =>
      isHorizontalMode
        ? prev.horizontal
          ? prev
          : { ...prev, horizontal: true }
        : prev.vertical
          ? prev
          : { ...prev, vertical: true }
    )
  }, [isHorizontalMode])

  useEffect(() => {
    if (!__DEV__) return
    const dimWindow = Dimensions.get('window')
    const dimScreen = Dimensions.get('screen')
    console.log(
      '[PlayDetail] orientation =',
      isHorizontalMode ? 'horizontal' : 'vertical',
      '| store =',
      JSON.stringify(windowSizeTools.getSize()),
      '| Dimensions.window =',
      JSON.stringify({ w: Math.round(dimWindow.width), h: Math.round(dimWindow.height) }),
      '| Dimensions.screen =',
      JSON.stringify({ w: Math.round(dimScreen.width), h: Math.round(dimScreen.height) })
    )
  }, [isHorizontalMode])

  const closeBgTuneDebug = useCallback(() => {
    updateSetting({ 'playDetail.bgTuneDebug': false })
  }, [])

  const applyProfile = useCallback(() => {
    const activation = activatePlayDetailProfile(style, isHorizontalMode, profiles, componentId)
    beginPlayDetailProfileSync()
    settingActions.updateSetting(activation.settings)
    endPlayDetailProfileSync()
    if (global.lx.playerStatus.isInitialized) {
      void setPlaybackRate(activation.profile.playbackRate).catch(() => {})
    }
  }, [componentId, isHorizontalMode, profiles, style])

  useEffect(() => {
    applyProfile()
  }, [applyProfile])

  /*
    ⚠️ 上游 `musicDetail/index.tsx:33` 的 `isExiting`（pop 开始前先撤掉沉浸封面）
    **在本项目的 RNN 版本里做不到**：`Navigation.events()` 只提供
    `registerComponentWillAppearListener` / `registerComponentDidAppearListener` /
    `registerComponentDidDisappearListener`（见 `lib/src/events/EventsRegistry.ts:39-55`），
    没有 will-disappear，而 `NavigationComponentListener` 也没有该回调。
    唯一能拿到的是"已经消失之后"，那时动画早跑完了，减负没有意义 —— 所以这里不接。

    `PageContent` 的 `simplifyBackground` 保留（默认 false），等未来的钩子再用。
  */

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
    <PageContent
      allowDynamicBackground
      enableGradientBg
      usePlayDetailBgValues
      forceDynamicBg={forceDynamicBg}
      plainBlurBackground={plainBlurBackground}
      maskStyleOverride="tint"
      maskStyleFadeProgress={lyricMaskFadeProgress}
      glassSourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID}
    >
      <StatusBar />
      <View style={styles.stack}>
        <OverlayHostProvider>
          {mountedDirs.vertical ? (
            <View
              style={[styles.layer, isHorizontalMode ? styles.layerHidden : null]}
              pointerEvents={isHorizontalMode ? 'none' : 'auto'}
            >
              <Vertical key="play-detail-vertical" componentId={componentId} />
            </View>
          ) : null}
          {mountedDirs.horizontal ? (
            <View
              style={[styles.layer, isHorizontalMode ? null : styles.layerHidden]}
              pointerEvents={isHorizontalMode ? 'auto' : 'none'}
            >
              <Horizontal key="play-detail-horizontal" componentId={componentId} />
            </View>
          ) : null}
          {/*
            均衡器独立弹窗：挂在屏幕层（OverlayHostProvider 内、方向子树外）。
            设置弹窗收起不会卸载它 —— 快捷区「均衡器」磁贴与按钮区都能唤起。
          */}
          <EqualizerPopup />
        </OverlayHostProvider>
      </View>
      {bgTuneDebug ? <BgTuneDebugOverlay onClose={closeBgTuneDebug} /> : null}
    </PageContent>
  )
}

const styles = StyleSheet.create({
  stack: {
    flex: 1,
    overflow: 'hidden',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  // 隐藏层只给透明度，不加 translateX：
  // 挪出屏幕会让树内 measureInWindow/onLayout 量到带 +10000 偏移的坐标，
  // 那份脏状态要等下一次旋转重新布局才刷新 —— 就是"第一次转横屏一定坏、转两次才好"。
  layerHidden: {
    opacity: 0,
  },
})
