import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import { drawerShadow } from '@/components/common/menu/panelShadow'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { QUALITY_RANK } from '@/core/music/utils'
import { setStatusText } from '@/core/player/playStatus'
import { useI18n } from '@/lang'
import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import playerAction from '@/store/player/action'
import playerState from '@/store/player/state'
import PanelHeader from './SettingPopup/components/PanelHeader'

export interface QualitySelectPopupType {
  show: () => void
}

interface QualityItem {
  quality: LX.Quality
  label: string
  name: string
}

const QUALITY_LABELS: Record<string, { prefix: string; name: string }> = {
  master: { prefix: '臻品母带', name: 'MASTER' },
  atmos_plus: { prefix: '臻品全景声', name: 'ATMOS+' },
  atmos: { prefix: '臻品全景声', name: 'ATMOS' },
  hires: { prefix: '臻品音质', name: 'HI-RES' },
  flac: { prefix: '无损音质', name: 'FLAC' },
  '320k': { prefix: '高品音质', name: '320K' },
  '192k': { prefix: '高品音质', name: '192K' },
  '128k': { prefix: '普通音质', name: '128K' },
}

const labelOf = (quality: LX.Quality) =>
  QUALITY_LABELS[quality] ?? { prefix: '', name: quality.toUpperCase() }

const BOX = 18
const FOOT_H = 30

export default forwardRef<QualitySelectPopupType, { compact?: boolean }>(
  ({ compact = false }, ref) => {
    const t = useI18n()
    const { ak, s } = useAk()
    const [selectedQuality, setSelectedQuality] = useState<LX.Quality>(playerState.playQuality)
    const panelRef = useRef<AnimatedSlideUpPanelType>(null)

    useImperativeHandle(ref, () => ({
      show() {
        setSelectedQuality(playerState.playQuality)
        panelRef.current?.setVisible(true)
      },
    }))

    const handleClose = useCallback(() => {
      panelRef.current?.setVisible(false)
    }, [])

    const handleSelect = useCallback(async (quality: LX.Quality) => {
      const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
      if (!musicInfo) return

      console.log(`USER_SELECT_QUALITY event=begin`)
      console.log(
        `USER_SELECT_QUALITY event=context song=${musicInfo.name} singer=${musicInfo.singer}`
      )
      console.log(`USER_SELECT_QUALITY event=context source=${musicInfo.source}`)
      const availableKeys = Object.keys(musicInfo.meta._qualitys ?? {}).join(', ')
      console.log(`[PLAYER][quality_user] available_qualities: ${availableKeys}`)
      console.log(`USER_SELECT_QUALITY event=context_end`)

      panelRef.current?.setVisible(false)
      setSelectedQuality(quality)
      playerAction.setPlayQuality(quality)

      setStatusText(`尝试切换 ${quality.toUpperCase()}`)

      const { setMusicUrl } = await import('@/core/player/player')
      setMusicUrl(musicInfo, true)

      console.log(`USER_SELECT_QUALITY event=end`)
    }, [])

    const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
    const qualitys = musicInfo?.meta?._qualitys as
      | Record<string, { size?: number | string | null }>
      | undefined

    const items: QualityItem[] = [...QUALITY_RANK]
      .reverse()
      .filter((q) => Boolean(qualitys?.[q]))
      .map((q) => {
        const labelInfo = labelOf(q)
        return { quality: q, label: labelInfo.prefix, name: labelInfo.name }
      })

    const tiers = String(items.length).padStart(2, '0')
    const currentInfo = labelOf(selectedQuality)
    const currentText = `${currentInfo.prefix} ${currentInfo.name}`.trim()
    const hairline = StyleSheet.hairlineWidth

    return (
      <AnimatedSlideUpPanel ref={panelRef} inline>
        <View
          style={[
            {
              flex: 1,
              borderTopLeftRadius: 14,
              borderTopRightRadius: 14,
              backgroundColor: ak.surface,
            },
            drawerShadow(ak.isDark),
          ]}
        >
          <View
            style={{
              flex: 1,
              overflow: 'hidden',
              borderTopLeftRadius: 14,
              borderTopRightRadius: 14,
            }}
          >
            <PanelSheetBackground />
            <PanelHandle onDragClose={handleClose} />
            <PanelHeader
              title={t('quality_popup_title')}
              subtitle="quality"
              meta={currentText}
              onClose={handleClose}
            />

            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: s(8) }}
            >
              {items.map((item, index) => {
                const active = item.quality === selectedQuality
                return (
                  <AkRow
                    key={item.quality}
                    label={item.label}
                    labelEn={item.name}
                    active={active}
                    last={index === items.length - 1}
                    onPress={() => {
                      void handleSelect(item.quality)
                    }}
                    right={
                      <View
                        style={{
                          width: s(BOX),
                          height: s(BOX),
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderWidth: hairline,
                          borderColor: active ? ak.accent : ak.borderStrong,
                          backgroundColor: active ? ak.accent : 'transparent',
                        }}
                      >
                        {active ? (
                          <SvgIcon name="check" rawSize={s(11)} color={ak.accentFg} />
                        ) : null}
                      </View>
                    }
                  />
                )
              })}
            </ScrollView>

            <View
              style={{
                height: s(FOOT_H),
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingHorizontal: s(16),
                borderTopWidth: hairline,
                borderTopColor: ak.border,
              }}
            >
              <Text
                size={8.5}
                color={ak.fgSubtle}
                style={{
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(8.5) * 0.14,
                  textTransform: 'uppercase',
                }}
              >
                {`${tiers} tiers`}
              </Text>
              <Text
                size={8.5}
                color={ak.fgSubtle}
                style={{
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(8.5) * 0.14,
                  textTransform: 'uppercase',
                }}
              >
                <Text size={8.5} color={ak.accent} style={{ fontWeight: '700' }}>
                  {tiers}
                </Text>
                {` available`}
              </Text>
            </View>
          </View>
        </View>
      </AnimatedSlideUpPanel>
    )
  }
)
