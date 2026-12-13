import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { Dimensions, ScrollView, StyleSheet, View } from 'react-native'

import LinearGradient from 'react-native-linear-gradient'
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
  const t = useI18n()
  const d = useDesign()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const k = getPageScaleSoft(windowWidth)
  const s = useCallback((v: number) => Math.round(v * k), [k])

  const panelHeight = Math.floor(((windowHeight || Dimensions.get('window').height) * 2) / 3)

  const contentWidth = windowWidth - s(28)
  const cardWidth = Math.floor((contentWidth - s(8)) / 2)
  const gap = s(8)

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

            <LinearGradient
              pointerEvents="none"
              colors={['transparent', d.accent, d.accent, 'transparent']}
              locations={[0, 0.22, 0.78, 1]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.topLine}
            />

        <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />

            <PanelHeader
              title={t('setting_player')}
              subtitle="play detail · settings"
              meta="11"
              expanded
              onToggle={() => panelRef.current?.setVisible(false)}
            />

            <ScrollView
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

              <SectionHead index="01" title={t('play_detail_section_quick')} en="quick actions" count="02" />
              <QuickActions />

              <SectionHead index="02" title={t('play_detail_section_display')} en="display & lyric" count="09" />
              <View style={styles.grid}>
                <View style={{ width: cardWidth, marginBottom: gap }}>
                  <SettingLyricProgress />
                </View>
                <View style={{ width: cardWidth, marginBottom: gap }}>
                  <SettingCoverSpin />
                </View>
                <View style={{ width: contentWidth, marginBottom: gap }}>
                  <SettingMiniLyricAlign />
                </View>
                <View style={{ width: contentWidth, marginBottom: gap }}>
                  <SettingLrcAlign />
                </View>
                <View style={{ width: contentWidth, marginBottom: gap }}>
                  <SettingShowPlayerOnLyric />
                </View>
              </View>

              <View style={{ marginBottom: gap }}>
                <SettingCoverSize />
              </View>
              <View style={{ marginBottom: gap }}>
                <SettingCoverRadius />
              </View>
              <View style={{ marginBottom: gap }}>
                <SettingLrcFontSize direction={direction} />
              </View>
              <View style={{ marginBottom: gap }}>
                <SettingMiniLyricFontSize />
              </View>

              <SectionHead index="03" title={t('play_detail_section_level')} en="level & rate" count="02" />
              <View style={{ marginBottom: gap }}>
                <SettingPlaybackRate />
              </View>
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
  topLine: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 1,
    opacity: 0.6,
  },
  handle: {
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
  },

  scroll: {
    flex: 1,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
})
