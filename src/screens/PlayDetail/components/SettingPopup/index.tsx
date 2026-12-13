import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'

import SongInfoCard from './components/SongInfoCard'
import QuickActions from './components/QuickActions'
import SectionHead from './components/SectionHead'
import PanelHeader from './components/PanelHeader'
import PanelHandle from '@/components/common/PanelHandle'
import { bindSubPanelParent, SubPanelHostContext } from './components/SubPanel'
import { useDesign } from './design'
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
  const d = useDesign()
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
          <View
            accessibilityLabel={t('setting_player')}
            style={[styles.sheet, { backgroundColor: d.sheet, borderTopColor: d.line }]}
          >
            <PanelSheetBackground />


            <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />

            <PanelHeader
              title={t('setting_player')}
              meta="11"
              expanded
              onToggle={() => panelRef.current?.setVisible(false)}
            />

            <ScrollView
              ref={scrollRef}
              style={styles.scroll}
              contentContainerStyle={{
                paddingTop: s(9),
                paddingLeft: s(14),
                paddingRight: s(14),
                paddingBottom: s(24),
              }}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="always"
            >
              <SongInfoCard />

              <SectionHead
                index="01"
                title={t('play_detail_section_quick')}
                count="02"
              />
              <QuickActions />

              <SectionHead
                index="02"
                title={t('play_detail_section_display')}
                count="09"
              />
              <SettingLyricProgress />
              <SettingCoverSpin />
              <SettingMiniLyricAlign />
              <SettingLrcAlign />
              <SettingShowPlayerOnLyric />
              <SettingCoverSize />
              <SettingCoverRadius />
              <SettingLrcFontSize direction={direction} />
              <SettingMiniLyricFontSize />

              <SectionHead
                index="03"
                title={t('play_detail_section_level')}
                count="02"
              />
              <SettingPlaybackRate />
              <SettingVolume />
            </ScrollView>
          </View>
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
  sheet: {
    flex: 1,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: 1,
    overflow: 'hidden',
  },
  scroll: {
    flex: 1,
  },
  grid: {
    flexDirection: 'column',
  },
})
