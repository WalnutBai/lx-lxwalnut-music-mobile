import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

import { SheetFrame } from '@/components/common/menu/sheetKit'
import SongInfoCard from './components/SongInfoCard'
import GroupCard from './components/GroupCard'
import QuickActions from './components/QuickActions'
import { bindSubPanelParent, SubPanelHostContext } from './components/SubPanel'
import { useI18n } from '@/lang'

import SettingLyricProgress from './settings/SettingLyricProgress'
import SettingLrcFontSize from './settings/SettingLrcFontSize'
import SettingLrcAlign from './settings/SettingLrcAlign'
import SettingMiniLyricAlign from './settings/SettingMiniLyricAlign'
import SettingCoverSpin from './settings/SettingCoverSpin'
import SettingCoverSize from './settings/SettingCoverSize'
import SettingCoverRadius from './settings/SettingCoverRadius'
import SettingMiniLyricFontSize from './settings/SettingMiniLyricFontSize'
import SettingShowPlayerOnLyric from './settings/SettingShowPlayerOnLyric'
import SettingVolume from './settings/SettingVolume'
import SettingPlaybackRate from './settings/SettingPlaybackRate'

interface SettingPopupProps {
  direction: 'vertical' | 'horizontal'
}

export interface SettingPopupType {
  show: () => void
}

export default forwardRef<SettingPopupType, SettingPopupProps>(({ direction }, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const scrollRef = useRef<ScrollView>(null)
  const t = useI18n()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const k = getPageScaleSoft(windowWidth)
  const s = useCallback((v: number) => Math.round(v * k), [k])

  const panelHeight = Math.floor(((windowHeight || Dimensions.get('window').height) * 2) / 3)

  const hostApi = useMemo(
    () => ({
      hide: () => panelRef.current?.setVisible(false),
      show: () => panelRef.current?.setVisible(true),
    }),
    []
  )

  useImperativeHandle(
    ref,
    () => ({
      show() {
        scrollRef.current?.scrollTo({ y: 0, animated: false })
        panelRef.current?.setVisible(true)
      },
    }),
    []
  )

  useEffect(
    () =>
      bindSubPanelParent(
        () => panelRef.current?.setVisible(false),
        () => panelRef.current?.setVisible(true)
      ),
    []
  )

  return (
    <AnimatedSlideUpPanel ref={panelRef} height={panelHeight} inline keepMounted>
      <SubPanelHostContext.Provider value={hostApi}>
        <View style={styles.host}>
          <SheetFrame
            title={t('setting_player')}
            onDragClose={() => panelRef.current?.setVisible(false)}
            fill
          >
            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={{ paddingTop: s(4), paddingBottom: s(16) }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
            >
              <SongInfoCard />

              <GroupCard>
                <QuickActions />
              </GroupCard>

              <GroupCard>
                <SettingMiniLyricAlign />
                <SettingLrcAlign />
                <SettingLyricProgress />
                <SettingCoverSpin />
                <SettingShowPlayerOnLyric />
                <SettingPlaybackRate />
                <SettingVolume />
                <SettingCoverSize />
                <SettingCoverRadius />
                <SettingLrcFontSize direction={direction} />
                <SettingMiniLyricFontSize />
              </GroupCard>
            </ScrollView>
          </SheetFrame>
        </View>
      </SubPanelHostContext.Provider>
    </AnimatedSlideUpPanel>
  )
})

const styles = StyleSheet.create({
  host: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  scroll: {
    flex: 1,
  },
})
