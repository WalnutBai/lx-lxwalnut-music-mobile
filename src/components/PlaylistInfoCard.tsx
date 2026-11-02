import { memo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'
import {
  COVER_RADIUS,
  COVER_SIZE,
  LANDSCAPE_DESC_MAX_HEIGHT,
} from '@/components/listDetailHeaderLayout'

export interface PlaylistInfoCardProps {
  name: string
  cover?: string
  isFavorites?: boolean
  platformName?: string
  platformColor?: string
  author?: string
  authorAvatar?: string
  playCount?: string
  desc?: string
  isLandscape?: boolean
  nativeIDS?: { pic?: string; title?: string }
}

export default memo(
  ({
    name,
    cover,
    isFavorites,
    platformName,
    platformColor,
    author,
    authorAvatar,
    playCount,
    desc,
    isLandscape = false,
    nativeIDS,
  }: PlaylistInfoCardProps) => {
    const theme = useTheme()
    const surface = useSurface()
    const [descExpanded, setDescExpanded] = useState(false)

    return (
      <View
        style={[styles.card, { backgroundColor: surface.surface, borderColor: surface.border }]}
      >
        <View style={styles.coverColumn}>
          <View style={styles.coverBox}>
            {isFavorites ? (
              <View style={styles.favoritesPlaceholder}>
                <Icon name="love-filled" color="#FF4D6A" size={36} />
              </View>
            ) : (
              <Image url={cover} style={styles.coverImage} nativeID={nativeIDS?.pic} />
            )}
            {platformName ? (
              <View style={[styles.platformTag, { backgroundColor: platformColor }]}>
                <Text size={11} color="#FFFFFF" numberOfLines={1}>
                  {platformName}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <View style={styles.infoBox} nativeID={nativeIDS?.title}>
          <View style={styles.nameRow}>
            <Text style={styles.name} size={22} color={theme['c-font-label']} numberOfLines={2}>
              {name}
            </Text>
          </View>
          <View style={styles.infoBottom}>
            {author ? (
              <View style={styles.authorRow}>
                {authorAvatar ? <Image url={authorAvatar} style={styles.authorAvatar} /> : null}
                <Text
                  style={styles.author}
                  size={14}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                >
                  {author}
                </Text>
              </View>
            ) : null}
            {playCount ? (
              <Text
                style={styles.playCount}
                size={12}
                color={theme['c-font-label']}
                numberOfLines={1}
              >
                播放 {playCount}
              </Text>
            ) : null}
            {desc ? (
              <ScrollView
                style={[styles.descWrapper, isLandscape && styles.descWrapperLandscape]}
                scrollEnabled={descExpanded}
                nestedScrollEnabled
                showsVerticalScrollIndicator={descExpanded}
              >
                <Text
                  size={12}
                  color={theme['c-font-label']}
                  numberOfLines={descExpanded ? undefined : 3}
                  onPress={() => setDescExpanded((expanded) => !expanded)}
                >
                  {desc}
                </Text>
              </ScrollView>
            ) : null}
          </View>
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  card: {
    width: '100%',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: COVER_SIZE,
  },
  coverColumn: {},
  coverBox: {
    width: COVER_SIZE,
    height: COVER_SIZE,
    borderRadius: COVER_RADIUS,
    overflow: 'hidden',
  },
  coverImage: { width: '100%', height: '100%' },
  favoritesPlaceholder: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  platformTag: {
    position: 'absolute',
    left: 7,
    top: 7,
    height: 20,
    paddingHorizontal: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBox: {
    flex: 1,
    marginLeft: 14,
    minHeight: COVER_SIZE,
    justifyContent: 'flex-start',
  },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  name: { fontWeight: 'bold', flexShrink: 1 },
  infoBottom: { flexShrink: 1 },
  authorRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  authorAvatar: { width: 18, height: 18, borderRadius: 9, marginRight: 6 },
  author: { flexShrink: 1, marginTop: 4 },
  playCount: { marginTop: 4 },
  descWrapper: { flexShrink: 1, maxHeight: 54, marginTop: 6 },
  descWrapperLandscape: { maxHeight: LANDSCAPE_DESC_MAX_HEIGHT, marginTop: 4 },
})
