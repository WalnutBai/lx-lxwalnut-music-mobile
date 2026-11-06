import { memo, useMemo, useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import ImagePreviewModal from '@/components/common/ImagePreviewModal'
import Text from '@/components/common/Text'
import ListControlPanel from '@/components/ListControlPanel'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'
import DetailSearchBar from '@/components/DetailSearchBar'
import { SelectionActionChips } from '@/components/Selection/SelectionContext'
import { createStyle } from '@/utils/tools'
import { dateFormat } from '@/utils/common'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import { navigations } from '@/navigation'
import {
  COVER_RADIUS,
  COVER_SIZE,
  LANDSCAPE_DESC_MAX_HEIGHT,
} from '@/components/listDetailHeaderLayout'

export interface AlbumArtistItem {
  id?: string | number
  mid?: string
  name: string
  picUrl?: string
}

export interface AlbumDetailInfo {
  name: string
  picUrl?: string
  publishTime?: string | number
  desc?: string
  total: number
  artists: AlbumArtistItem[]
  source: string
}

interface Props {
  detailInfo: AlbumDetailInfo
  componentId: string
  collectMode: 'online' | 'local'
  isCollected: boolean
  collectLabel: string
  /** Platform collect callback; when omitted the left "collect album" button is not rendered
   *  (KuGou / KuWo / Migu / Bilibili and similar platforms) */
  onCollect?: () => void
  onSubscribePress?: () => void
  isSubscribed?: boolean
  showSearchBar: boolean
  searchText: string
  isFuzzySearch: boolean
  onToggleSearch: () => void
  onSearchTextChanged: (text: string) => void
  onToggleSearchMode: () => void
  onBatchOperate: () => void
  onPlayAll: () => void
}

export default memo(
  ({
    detailInfo,
    componentId,
    collectMode,
    isCollected,
    collectLabel,
    onCollect,
    onSubscribePress,
    isSubscribed,
    showSearchBar,
    searchText,
    isFuzzySearch,
    onToggleSearch,
    onSearchTextChanged,
    onToggleSearchMode,
    onBatchOperate,
    onPlayAll,
  }: Props) => {
    const theme = useTheme()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()
    const [isPreviewVisible, setPreviewVisible] = useState(false)

    const isLandscape = winWidth > winHeight

    const handleArtistPress = (artist: AlbumArtistItem) => {
      if (!artist.id && !artist.mid) return
      navigations.pushArtistDetailScreen(componentId, {
        id: String(artist.id || artist.mid),
        mid: artist.mid ? String(artist.mid) : undefined,
        name: artist.name,
        picUrl: artist.picUrl,
        source: detailInfo.source,
      })
    }

    const artistsNode = useMemo(() => {
      const artists = detailInfo.artists.filter((a) => a.name)
      if (!artists.length) return null
      return (
        <View style={styles.artistRow}>
          {artists.map((artist, index) => {
            const clickable = Boolean(artist.id || artist.mid)
            const label = `${artist.name}${index < artists.length - 1 ? ' / ' : ''}`
            return clickable ? (
              <TouchableOpacity
                key={`${artist.id ?? artist.mid ?? artist.name}_${index}`}
                onPress={() => handleArtistPress(artist)}
              >
                <Text
                  style={styles.artistNameClickable}
                  size={14}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                >
                  {label}
                </Text>
              </TouchableOpacity>
            ) : (
              <Text
                key={`${artist.name}_${index}`}
                size={14}
                color={theme['c-font-label']}
                numberOfLines={1}
              >
                {label}
              </Text>
            )
          })}
        </View>
      )
    }, [detailInfo.artists, detailInfo.source, componentId, theme])

    const publishText = useMemo(() => {
      const raw = detailInfo.publishTime
      if (!raw) return ''
      return dateFormat(raw, 'Y.M.D') || String(raw)
    }, [detailInfo.publishTime])

    return (
      <View style={styles.container}>
        <View
          style={[styles.content, { paddingTop: statusBarHeight }]}
          pointerEvents="box-none"
        >
          {}
          <View style={styles.searchRow}>
            <DetailSearchBar
              placeholder="搜索专辑歌曲"
              value={searchText}
              onChangeText={onSearchTextChanged}
            />
          </View>
          <View
            style={[
              styles.mainRow,
              styles.infoCard,
              { backgroundColor: theme['c-surface'], borderColor: theme['c-surface-border'] },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={!detailInfo.picUrl}
              onPress={() => setPreviewVisible(true)}
              style={styles.coverBox}
            >
              <Image url={detailInfo.picUrl} style={styles.coverImage} />
            </TouchableOpacity>
            <View style={styles.infoBox}>
              <View style={styles.nameRow}>
                <Text style={styles.name} size={22} color={theme['c-font-label']} numberOfLines={2}>
                  {detailInfo.name}
                </Text>
              </View>
              <View style={styles.infoBottom}>
                {artistsNode}
                {!!publishText && (
                  <Text
                    style={styles.metaText}
                    size={12}
                    color={theme['c-font-label']}
                    numberOfLines={1}
                  >
                    {publishText}
                  </Text>
                )}
                {!!detailInfo.desc && (
                  <View style={[styles.descWrapper, isLandscape && styles.descWrapperLandscape]}>
                    <Text size={12} color={theme['c-font-label']} numberOfLines={3}>
                      {detailInfo.desc}
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>

          <ListHeaderBottomArea
            isLandscape={isLandscape}
            showSearchBar={showSearchBar}
            searchText={searchText}
            onSearchTextChanged={onSearchTextChanged}
            panel={
              <ListControlPanel
                songCount={detailInfo.total}
                onPlayAll={onPlayAll}
                onBatchOperate={onBatchOperate}
                onSearchPress={onToggleSearch}
                /*
                  2026-11-05 fix for "NetEase albums have no collect button": this used to pick
                  by `collectMode` — only `local` put collect on the left, while `online`
                  (NetEase / QQ) relied on the heart on the right (`onSubscribePress`). That
                  heart was removed entirely on user request, so an online album ended up with
                  no collect anywhere. Platform collect now always goes through the left button
                  and `onCollect` is passed straight through; the caller `AlbumDetail` already
                  filters by platform, passing a callback only for wy / tx, so other platforms
                  get undefined and render nothing.
                */
                onCollect={onCollect}
                collectLabel={collectLabel}
                isCollected={isCollected}
                isSubscribed={isSubscribed}
              />
            }
          />
          <SelectionActionChips />
        </View>

        <ImagePreviewModal
          visible={isPreviewVisible}
          url={detailInfo.picUrl}
          name={detailInfo.name || 'album'}
          onClose={() => setPreviewVisible(false)}
        />
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    width: '100%',
  },
  content: {
    width: '100%',
    paddingHorizontal: 9,
    paddingBottom: 10,
  },

  searchRow: {
    flexDirection: 'row',
    height: 34,
    marginBottom: 10,
    paddingLeft: 54,
  },
  infoCard: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  mainRow: {
    minHeight: COVER_SIZE,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  coverBox: {
    width: COVER_SIZE,
    height: COVER_SIZE,
    borderRadius: COVER_RADIUS,
    overflow: 'hidden',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  infoBox: {
    flex: 1,
    marginLeft: 14,
    justifyContent: 'flex-end',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    fontWeight: 'bold',
    flexShrink: 1,
  },
  infoBottom: {
    flexShrink: 1,
  },
  artistRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 6,
  },
  artistNameClickable: {
    textDecorationLine: 'underline',
  },
  metaText: {
    marginTop: 4,
    flexShrink: 1,
  },
  descWrapper: {
    flexShrink: 1,
    maxHeight: 54,
    marginTop: 6,
  },
  descWrapperLandscape: {
    maxHeight: LANDSCAPE_DESC_MAX_HEIGHT,
    marginTop: 4,
  },
})
