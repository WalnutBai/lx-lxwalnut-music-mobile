import { forwardRef, useCallback, useImperativeHandle, useRef, useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Text from '@/components/common/Text'
import { SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useWindowSize } from '@/utils/hooks'
import { QUALITY_RANK } from '@/core/music/utils'
import { setStatusText } from '@/core/player/playStatus'
import { useI18n } from '@/lang'
import playerAction from '@/store/player/action'
import playerState from '@/store/player/state'
import { fetchActualQualities as jooxFetchActualQualities } from '@/utils/musicSdk/joox/musicDetail.js'

export interface QualitySelectPopupType {
  show: () => void
}

interface QualityMeta {
  label: string
  name: string
}

const QUALITY_LABELS: Record<string, QualityMeta> = {
  master: { label: '母带', name: 'Master' },
  atmos_plus: { label: '臻品全景声', name: 'Atmos2.0' },
  atmos: { label: '全景声', name: 'Atmos' },
  hires: { label: '高解析度', name: 'Hi-Res' },
  flac: { label: '无损', name: 'FLAC' },
  '320k': { label: '高品质', name: '320K' },
  '192k': { label: '高品质', name: '192K' },
  '128k': { label: '标准', name: '128K' },
}

const QUALITY_COLORS: Record<string, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '192k': '#888888',
  '128k': '#888888',
}

const labelOf = (quality: LX.Quality): QualityMeta =>
  QUALITY_LABELS[quality] ?? { label: quality.toUpperCase(), name: quality.toUpperCase() }

const sizeText = (size?: number | string | null) => {
  if (size == null || size === '') return ''
  if (typeof size === 'string') return size
  if (!Number.isFinite(size)) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let value = size
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)}${units[unit]}`
}

export default forwardRef<QualitySelectPopupType, { compact?: boolean }>((_props, ref) => {
  const t = useI18n()
  const { s, palette } = useSheetPalette()
  const { height: windowHeight } = useWindowSize()
  const [selectedQuality, setSelectedQuality] = useState<LX.Quality>(playerState.playQuality)
  const [jooxQualities, setJooxQualities] = useState<Record<string, { size?: string }> | null>(null)
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)

  useImperativeHandle(ref, () => ({
    show() {
      setSelectedQuality(playerState.playQuality)
      setJooxQualities(null)
      const info = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
      if (info && (info.source as string) === 'joox') {
        void jooxFetchActualQualities(info).then((actual) => {
          if (playerState.playMusicInfo.musicInfo?.id === info.id && actual) setJooxQualities(actual)
        })
      }
      panelRef.current?.setVisible(true)
    },
  }))

  const handleClose = useCallback(() => {
    panelRef.current?.setVisible(false)
  }, [])

  const handleSelect = useCallback(async (quality: LX.Quality) => {
    const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
    if (!musicInfo) return

    panelRef.current?.setVisible(false)
    setSelectedQuality(quality)
    playerAction.setPlayQuality(quality)

    setStatusText(`尝试切换 ${quality.toUpperCase()}`)

    const { setMusicUrl } = await import('@/core/player/player')
    setMusicUrl(musicInfo, true)
  }, [])

  const musicInfo = playerState.playMusicInfo.musicInfo as LX.Music.MusicInfoOnline | null
  const qualitys = jooxQualities ?? (musicInfo?.meta?._qualitys as
    | Record<string, { size?: number | string | null }>
    | undefined)

  const items = QUALITY_RANK
    .filter((quality) => Boolean(qualitys?.[quality]))
    .map((quality) => ({
      quality,
      ...labelOf(quality),
      size: sizeText(qualitys?.[quality]?.size),
    }))

  const sheetHeight = Math.min(
    Math.floor((windowHeight || 844) * 0.86),
    items.length * s(48) + s(130)
  )

  return (
    <AnimatedSlideUpPanel ref={panelRef} height={sheetHeight} inline>
      <SheetFrame title={t('quality_popup_title')} onDragClose={handleClose} fill>
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: s(14), paddingBottom: s(14) }}
        >
          <View
            style={{
              borderRadius: s(16),
              backgroundColor: palette.card,
              paddingVertical: s(4),
              overflow: 'hidden',
            }}
          >
            {items.map((item) => {
              const active = item.quality === selectedQuality
              return (
                <Pressable
                  key={item.quality}
                  onPress={() => {
                    void handleSelect(item.quality)
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    height: s(48),
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: s(12),
                    paddingHorizontal: s(16),
                  }}
                >
                  <Text
                    size={15}
                    color={QUALITY_COLORS[item.quality] ?? palette.fg}
                    numberOfLines={1}
                    style={{ fontWeight: active ? '700' : '400' }}
                  >
                    {item.name}
                  </Text>
                  <Text size={12.5} color={palette.fg2} numberOfLines={1}>
                    {item.size}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        </ScrollView>
      </SheetFrame>
    </AnimatedSlideUpPanel>
  )
})
