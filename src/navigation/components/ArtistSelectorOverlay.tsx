import { memo, useCallback, useEffect, useRef } from 'react'
import { Navigation } from 'react-native-navigation'
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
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
        <View style={[styles.panel, { backgroundColor: theme['c-popup-background'] }]}>
          <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
            <Text size={20} color={theme['c-font']}>
              选择艺人
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="关闭艺人选择"
              hitSlop={8}
              onPress={() => close()}
            >
              <Text size={24} color={theme['c-font-label']}>
                ×
              </Text>
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="always" showsVerticalScrollIndicator={false}>
            {artists.map((artist) => {
              const imageUrl = getArtistImage(artist)
              return (
                <TouchableOpacity
                  key={String(artist.id)}
                  accessibilityRole="button"
                  accessibilityLabel={`选择艺人 ${artist.name}`}
                  onPress={() => close(artist)}
                  style={[styles.item, { borderBottomColor: theme['c-border-background'] }]}
                >
                  {imageUrl ? (
                    <Image url={imageUrl} style={styles.avatar} />
                  ) : (
                    <View style={[styles.avatar, styles.avatarPlaceholder]}>
                      <SvgIcon name="artist" size={24} color={theme['c-font-label']} />
                    </View>
                  )}
                  <Text size={17} color={theme['c-font']} style={styles.name}>
                    {artist.name}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </ScrollView>
        </View>
      </AnimatedSlideUpPanel>
    </View>
  )
})

ArtistSelectorOverlay.displayName = 'ArtistSelectorOverlay'

const styles = StyleSheet.create({
  root: { flex: 1 },
  mask: { backgroundColor: 'rgba(0,0,0,0.5)' },
  panel: {
    flex: 1,
    paddingBottom: 16,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    overflow: 'hidden',
  },
  header: {
    minHeight: 64,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  item: {
    minHeight: 68,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    marginRight: 16,
  },
  avatarPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  name: {
    flex: 1,
  },
})

export default ArtistSelectorOverlay
