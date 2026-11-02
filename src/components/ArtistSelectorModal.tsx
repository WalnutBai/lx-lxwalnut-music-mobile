import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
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
    return '163blur兜底(https://music.163.com/api/img/blur/cover/{id}，非 wy id 大概率 404)'
  return '无任何图源→占位图标'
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
        `[歌手弹窗][弹窗] 收到展示请求：歌手数=${nextArtists.length} 明细=${JSON.stringify(
          nextArtists.map((a) => ({ id: a.id, name: a.name }))
        )}`
      )
      for (const a of nextArtists) {
        const url = getArtistImage(a)
        console.log(
          `[歌手弹窗][头像] 弹窗取图 name="${a.name}" id=${a.id} 最终URL=${url || '(空→占位图标)'} 来源=${getArtistImageSource(a)}`
        )
      }
      setArtists(nextArtists)
      onSelectRef.current = onSelect
      panelRef.current?.setVisible(true)
    },
  }))

  const handleSelect = (artist: Artist) => {
    console.log(`[歌手弹窗][弹窗] 用户选定歌手 name="${artist.name}" id=${artist.id}`)
    panelRef.current?.setVisible(false)
    onSelectRef.current(artist)
  }

  return (
    <AnimatedSlideUpPanel
      ref={panelRef}
      height={Math.min(Math.max(220, height * 0.55), height * 0.8)}
    >
      {/* 底部上滑面板：与设置页所有弹层同一套底（`c-popup-background` = 上游 backdrop） */}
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
                        `[歌手弹窗][头像] 加载失败（弹窗内显示占位图标） name="${artist.name}" id=${artist.id} url=${failedUrl} 来源=${getArtistImageSource(artist)}`
                      )
                    }}
                  />
                ) : (
                  <View style={[styles.avatar, styles.avatarPlaceholder]}>
                    <Icon name="artist" size={24} color={theme['c-font-label']} />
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
