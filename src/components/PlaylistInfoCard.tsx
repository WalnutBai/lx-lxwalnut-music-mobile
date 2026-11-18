import { memo, useState, type ReactNode } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { createStyle } from '@/utils/tools'
import { setSpText } from '@/utils/pixelRatio'
import { useSurface, useTheme } from '@/store/theme/hook'
import { COVER_RADIUS, COVER_SIZE } from '@/components/listDetailHeaderLayout'

const DESC_FONT_SIZE = 12
const DESC_LINE_HEIGHT = Math.ceil(setSpText(DESC_FONT_SIZE) * 1.45)
const DESC_COLLAPSED_LINES_PORTRAIT = 3
const DESC_COLLAPSED_LINES_LANDSCAPE = 2
const DESC_EXPANDED_HEIGHT_PORTRAIT = 180
const DESC_EXPANDED_HEIGHT_LANDSCAPE = 132

interface PlaylistInfoCardProps {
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
  titleExtra?: ReactNode
  stats?: ReactNode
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
    titleExtra,
    stats,
  }: PlaylistInfoCardProps) => {
    const theme = useTheme()
    const surface = useSurface()
    const [descExpanded, setDescExpanded] = useState(false)

    const descLines = isLandscape ? DESC_COLLAPSED_LINES_LANDSCAPE : DESC_COLLAPSED_LINES_PORTRAIT
    const descHeight = descExpanded
      ? isLandscape
        ? DESC_EXPANDED_HEIGHT_LANDSCAPE
        : DESC_EXPANDED_HEIGHT_PORTRAIT
      : descLines * DESC_LINE_HEIGHT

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
              <View
                style={[
                  styles.platformTag,
                  { borderColor: platformColor, backgroundColor: `${platformColor}26` },
                ]}
              >
                <Text size={11} color={platformColor} numberOfLines={1}>
                  {}
                  {platformName.replace(/音[乐樂]$/, '')}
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
            {titleExtra ? <View style={styles.titleExtra}>{titleExtra}</View> : null}
          </View>
          {stats ? <View style={styles.statsRow}>{stats}</View> : null}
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
                style={[styles.descWrapper, { marginTop: isLandscape ? 4 : 6, height: descHeight }]}
                scrollEnabled={descExpanded}
                nestedScrollEnabled
                showsVerticalScrollIndicator={descExpanded}
              >
                <Text
                  size={DESC_FONT_SIZE}
                  color={theme['c-font-label']}
                  numberOfLines={descExpanded ? undefined : descLines}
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
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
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
  titleExtra: { marginLeft: 10, flexShrink: 0 },
  statsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  name: { fontWeight: 'bold', flexShrink: 1 },
  infoBottom: { flexShrink: 1 },
  authorRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  authorAvatar: { width: 18, height: 18, borderRadius: 9, marginRight: 6 },
  author: { flexShrink: 1, marginTop: 4 },
  playCount: { marginTop: 4 },
  descWrapper: { flexShrink: 0 },
})
