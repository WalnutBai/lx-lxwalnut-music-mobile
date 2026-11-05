import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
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

export interface ArtistSelectorModalType {
  show: (artists: Artist[], onSelect: (artist: Artist) => void) => void
}

const getArtistImage = (artist: Artist) =>
  artist.avatar ||
  artist.picUrl ||
  artist.img1v1Url ||
  artist.cover ||
  artist.singerPic ||
  (artist.id ? `https://music.163.com/api/img/blur/cover/${artist.id}` : '')

const getArtistImageSource = (artist: Artist): string => {
  if (artist.avatar) return 'avatar'
  if (artist.picUrl) return 'picUrl'
  if (artist.img1v1Url) return 'img1v1Url'
  if (artist.cover) return 'cover'
  if (artist.singerPic) return 'singerPic'
  if (artist.id)
    return '163_blur_fallback(https://music.163.com/api/img/blur/cover/{id}, non-wy id likely 404)'
  return 'no_image_source -> placeholder'
}

export default forwardRef<ArtistSelectorModalType, Record<string, never>>((props, ref) => {
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const [artists, setArtists] = useState<Artist[]>([])
  const onSelectRef = useRef<(artist: Artist) => void>(() => {})
  const theme = useTheme()
  const { height } = useWindowSize()

  useImperativeHandle(ref, () => ({
    show(nextArtists, onSelect) {
      console.log(
        `[ARTIST_MODAL][modal] show_request artists=${nextArtists.length} detail=${JSON.stringify(
          nextArtists.map((a) => ({ id: a.id, name: a.name }))
        )}`
      )
      for (const a of nextArtists) {
        const url = getArtistImage(a)
        console.log(
          `[ARTIST_MODAL][avatar] modal_resolve name="${a.name}" id=${a.id} finalUrl=${url || '(empty -> placeholder)'} source=${getArtistImageSource(a)}`
        )
      }
      setArtists(nextArtists)
      onSelectRef.current = onSelect
      panelRef.current?.setVisible(true)
    },
  }))

  const handleSelect = (artist: Artist) => {
    console.log(`[ARTIST_MODAL][modal] artist_selected name="${artist.name}" id=${artist.id}`)
    panelRef.current?.setVisible(false)
    onSelectRef.current(artist)
  }

  return (
    <AnimatedSlideUpPanel
      ref={panelRef}
      height={Math.min(Math.max(220, height * 0.55), height * 0.8)}
    >
      {}
      <View style={[styles.panel, { backgroundColor: theme['c-popup-background'] }]}>
        <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
          <Text size={20} color={theme['c-font']}>
            选择艺人
          </Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="关闭艺人选择"
            hitSlop={8}
            onPress={() => panelRef.current?.setVisible(false)}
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
                onPress={() => handleSelect(artist)}
                style={[styles.item, { borderBottomColor: theme['c-border-background'] }]}
              >
                {imageUrl ? (
                  <Image
                    url={imageUrl}
                    style={styles.avatar}
                    onError={(failedUrl) => {
                      console.log(
                        `[ARTIST_MODAL][avatar] load_failed (placeholder shown) name="${artist.name}" id=${artist.id} url=${failedUrl} source=${getArtistImageSource(artist)}`
                      )
                    }}
                  />
                ) : (
                  <View style={[styles.avatar, styles.avatarPlaceholder]}>
                    {/* SVG 版歌手图标（用户选定）；原 IcoMoon 无此字形，原来渲染的是空白 */}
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
  )
})

const styles = StyleSheet.create({
  panel: {
    flex: 1,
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
