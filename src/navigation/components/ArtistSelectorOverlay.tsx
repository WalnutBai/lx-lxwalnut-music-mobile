import { memo, useCallback, useEffect, useRef } from 'react'
import { Navigation } from 'react-native-navigation'
import { Pressable, ScrollView, StyleSheet, TouchableWithoutFeedback, View } from 'react-native'

import { PANEL_BACKDROP_COLOR } from '@/components/common/AnimatedSlideUpPanel'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { SheetFrame, useSheetPalette } from '@/components/common/menu/sheetKit'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'

export interface Artist {
  id: string | number
  name: string
  avatar?: string
  picUrl?: string
  img1v1Url?: string
  cover?: string
  singerPic?: string
}

interface Props {
  componentId: string
  artists: Artist[]
  onSelect?: (artist: Artist) => void
  onCancel?: () => void
}

const getArtistImage = (artist: Artist) =>
  artist.avatar ||
  artist.picUrl ||
  artist.img1v1Url ||
  artist.cover ||
  artist.singerPic ||
  (artist.id ? `https://music.163.com/api/img/blur/cover/${artist.id}` : '')

const ArtistSelectorOverlay = memo(({ componentId, artists, onSelect, onCancel }: Props) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const theme = useTheme()
  const { s, palette } = useSheetPalette()
  const { height } = useWindowSize()
  const closedRef = useRef(false)

  const panelHeight = Math.min(Math.max(220, height * 0.55), height * 0.8)

  useEffect(() => {
    panelRef.current?.setVisible(true)
  }, [])

  const close = useCallback(
    (artist?: Artist) => {
      if (closedRef.current) return
      closedRef.current = true
      panelRef.current?.setVisible(false)
      void Navigation.dismissOverlay(componentId)
      if (artist) onSelect?.(artist)
      else onCancel?.()
    },
    [componentId, onSelect, onCancel]
  )

  return (
    <View style={styles.root}>
      <TouchableWithoutFeedback onPress={() => close()}>
        <View style={[StyleSheet.absoluteFill, styles.mask]} />
      </TouchableWithoutFeedback>
      <AnimatedSlideUpPanel
        ref={panelRef}
        height={panelHeight}
        inline
        showBackdrop={false}
        onHide={() => close()}
      >
        <SheetFrame title="选择艺人" onDragClose={() => close()} fill>
          <ScrollView
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="always"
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
              {artists.map((artist) => {
                const imageUrl = getArtistImage(artist)
                return (
                  <Pressable
                    key={String(artist.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`选择艺人 ${artist.name}`}
                    onPress={() => close(artist)}
                    style={({ pressed }) => ({
                      height: s(60),
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: s(12),
                      paddingHorizontal: s(16),
                      backgroundColor: pressed ? palette.chip : 'transparent',
                    })}
                  >
                    {imageUrl ? (
                      <Image url={imageUrl} style={styles.avatar} />
                    ) : (
                      <View style={[styles.avatar, styles.avatarPlaceholder]}>
                        <SvgIcon name="artist" size={22} color={theme['c-font-label']} />
                      </View>
                    )}
                    <Text
                      size={15}
                      color={palette.fg}
                      numberOfLines={1}
                      style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, fontWeight: '500' }}
                    >
                      {artist.name}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          </ScrollView>
        </SheetFrame>
      </AnimatedSlideUpPanel>
    </View>
  )
})

ArtistSelectorOverlay.displayName = 'ArtistSelectorOverlay'

const styles = StyleSheet.create({
  root: { flex: 1 },
  mask: { backgroundColor: PANEL_BACKDROP_COLOR },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  avatarPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
})

export default ArtistSelectorOverlay
