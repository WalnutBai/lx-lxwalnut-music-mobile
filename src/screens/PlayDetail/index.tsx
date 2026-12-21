import { useCallback, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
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
import {
  WindowMetricsProvider,
  WindowScreenProvider,
  useOrientationMetrics,
} from '@/utils/windowMetrics'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useOrientation() === 'horizontal'
  const {
    vertical: verticalMetrics,
    horizontal: horizontalMetrics,
    verticalScreen,
    horizontalScreen,
  } = useOrientationMetrics()
  const style = useSettingValue('playDetail.style.newUI')
  const profiles = useSettingValue('playDetail.profiles')
  const bgDynamic = useSettingValue('playDetail.bgDynamic' as keyof LX.AppSetting) as
    | boolean
    | undefined
  const plainBlurBackground = usePlainBlurBackground()
  const forceDynamicBg = bgDynamic !== false && !plainBlurBackground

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
      immersiveCover={style === 'v3'}
      glassSourceNativeId={PLAY_DETAIL_GLASS_SOURCE_ID}
    >
      <StatusBar />
      <View style={styles.stack}>
        <OverlayHostProvider>
          <WindowMetricsProvider value={verticalMetrics}>
            <WindowScreenProvider value={verticalScreen}>
              <View
                pointerEvents={isHorizontalMode ? 'none' : 'auto'}
                style={[
                  styles.layer,
                  {
                    width: verticalScreen.width,
                    height: verticalScreen.height,
                    opacity: isHorizontalMode ? 0 : 1,
                    zIndex: isHorizontalMode ? 0 : 1,
                  },
                ]}
              >
                <Vertical key="play-detail-vertical" componentId={componentId} />
              </View>
            </WindowScreenProvider>
          </WindowMetricsProvider>
          <WindowMetricsProvider value={horizontalMetrics}>
            <WindowScreenProvider value={horizontalScreen}>
              <View
                pointerEvents={isHorizontalMode ? 'auto' : 'none'}
                style={[
                  styles.layer,
                  {
                    width: horizontalScreen.width,
                    height: horizontalScreen.height,
                    opacity: isHorizontalMode ? 1 : 0,
                    zIndex: isHorizontalMode ? 1 : 0,
                  },
                ]}
              >
                <Horizontal key="play-detail-horizontal" componentId={componentId} />
              </View>
            </WindowScreenProvider>
          </WindowMetricsProvider>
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
    overflow: 'hidden',
  },
})
