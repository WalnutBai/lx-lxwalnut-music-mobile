import { useCallback, useEffect, useState } from 'react'
import { Dimensions, StyleSheet, View } from 'react-native'
import { Navigation } from 'react-native-navigation'
import useOrientation from '@/hooks/useOrientation'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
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
import { windowSizeTools } from '@/utils/windowSizeTools'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useOrientation() === 'horizontal'
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')
  const bgDynamic = useSettingValue('playDetail.bgDynamic' as keyof LX.AppSetting) as
    | boolean
    | undefined
  const plainBlurBackground = usePlainBlurBackground()
  const forceDynamicBg = bgDynamic !== false && !plainBlurBackground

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
      forceDynamicBg={forceDynamicBg}
      plainBlurBackground={plainBlurBackground}
      /* 沉浸封面（顶部清晰封面带）是「样式 3」的设计，样式 2 不要这一层 */
      immersiveCover={style === 'v3'}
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
