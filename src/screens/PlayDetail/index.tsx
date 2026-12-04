import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { Animated, AppState, StyleSheet, View } from 'react-native'
import { Navigation } from 'react-native-navigation'
import LinearGradient from 'react-native-linear-gradient'
import MaskedView from '@react-native-masked-view/masked-view'
import useOrientation from '@/hooks/useOrientation'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { landscapeLyricWidth } from './Horizontal/constant'
import EqualizerPopup from './components/EqualizerPopup'
import PageContent from '@/components/PageContent'
import { OverlayHostProvider } from '@/components/common/OverlayHost'
import { PLAY_DETAIL_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'
import StatusBar from '@/components/common/StatusBar'
import { useSettingValue } from '@/store/setting/hook'
import settingActions from '@/store/setting/action'
import { setPlaybackRate } from '@/plugins/player'
import {
  activatePlayDetailProfile,
  beginPlayDetailProfileSync,
  deactivatePlayDetailProfile,
  endPlayDetailProfileSync,
} from '@/core/playDetailProfile'
import usePlainBlurBackground from './usePlainBlurBackground'
import { FoliaBackgroundContext, type FoliaBackground } from './folia/FoliaSurface'
import { PlayDetailVisibilityContext } from './visibility'
import { getPortraitLyricImmersive, subscribePortraitLyricImmersive } from './immersiveState'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useOrientation() === 'horizontal'
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')
  const bgDynamic = useSettingValue('playDetail.bgDynamic' as keyof LX.AppSetting) as
    | boolean
    | undefined
  const plainBlurBackground = usePlainBlurBackground()
  const forceDynamicBg = bgDynamic !== false && !plainBlurBackground
  const [foliaBackground, setFoliaBackground] = useState<FoliaBackground | null>(null)
  const [landscapeFoliaBackground, setLandscapeFoliaBackground] = useState<FoliaBackground | null>(null)
  const activeFoliaBackground = isHorizontalMode ? landscapeFoliaBackground : foliaBackground
  // 竖屏歌词沉浸时去掉上下区域的取色层（横屏的混合层不受影响）
  const portraitImmersive = useSyncExternalStore(
    subscribePortraitLyricImmersive,
    getPortraitLyricImmersive
  )
  const showFoliaTintLayer = activeFoliaBackground != null && (isHorizontalMode || !portraitImmersive)
  const [pageVisible, setPageVisible] = useState(true)
  const [appActive, setAppActive] = useState(AppState.currentState === 'active')
  const visible = pageVisible && appActive

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setAppActive(state === 'active'))
    setAppActive(AppState.currentState === 'active')
    return () => subscription.remove()
  }, [])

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

  useEffect(() => {
    const appearSubscription = Navigation.events().registerComponentDidAppearListener(
      ({ componentId: appearedId }) => {
        if (appearedId !== componentId) return
        setPageVisible(true)
        applyProfile()
      }
    )
    const disappearSubscription = Navigation.events().registerComponentDidDisappearListener(
      ({ componentId: disappearedId }) => {
        if (disappearedId !== componentId) return
        setPageVisible(false)
        deactivatePlayDetailProfile(componentId)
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
      disableBackground={portraitImmersive}
      forceDynamicBg={forceDynamicBg}
      plainBlurBackground={plainBlurBackground}
      immersiveCover={style === 'v3'}
      glassSourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID}
    >
      <StatusBar />
      <View style={styles.stack}>
        {showFoliaTintLayer && activeFoliaBackground ? (
          <Animated.View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              { opacity: activeFoliaBackground.opacity },
              !isHorizontalMode && { backgroundColor: activeFoliaBackground.color },
            ]}
          >
            {isHorizontalMode && (
              <MaskedView
                style={styles.landscapeBlend}
                androidRenderingMode="hardware"
                maskElement={
                  <LinearGradient
                    style={StyleSheet.absoluteFill}
                    colors={['#00000000', '#000000']}
                    locations={[0.25, 1]}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                  />
                }
              >
                <LinearGradient
                  style={StyleSheet.absoluteFill}
                  colors={activeFoliaBackground.edgeTones ?? [activeFoliaBackground.color, activeFoliaBackground.color]}
                />
              </MaskedView>
            )}
          </Animated.View>
        ) : null}
        <OverlayHostProvider>
          {mountedDirs.vertical ? (
            <View
              style={[styles.layer, isHorizontalMode ? styles.layerHidden : null]}
              pointerEvents={isHorizontalMode ? 'none' : 'auto'}
            >
              <FoliaBackgroundContext.Provider value={setFoliaBackground}>
                <PlayDetailVisibilityContext.Provider value={visible && !isHorizontalMode}>
                  <Vertical key="play-detail-vertical" componentId={componentId} />
                </PlayDetailVisibilityContext.Provider>
              </FoliaBackgroundContext.Provider>
            </View>
          ) : null}
          {mountedDirs.horizontal ? (
            <View
              style={[styles.layer, isHorizontalMode ? null : styles.layerHidden]}
              pointerEvents={isHorizontalMode ? 'auto' : 'none'}
            >
              <FoliaBackgroundContext.Provider value={setLandscapeFoliaBackground}>
                <PlayDetailVisibilityContext.Provider value={visible && isHorizontalMode}>
                  <Horizontal key="play-detail-horizontal" componentId={componentId} />
                </PlayDetailVisibilityContext.Provider>
              </FoliaBackgroundContext.Provider>
            </View>
          ) : null}
          {}
          <EqualizerPopup />
        </OverlayHostProvider>
      </View>
    </PageContent>
  )
}

const styles = StyleSheet.create({
  stack: {
    flex: 1,
    overflow: 'hidden',
  },
  landscapeBlend: {
    ...StyleSheet.absoluteFillObject,
    right: landscapeLyricWidth,
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },

  layerHidden: {
    opacity: 0,
  },
})
