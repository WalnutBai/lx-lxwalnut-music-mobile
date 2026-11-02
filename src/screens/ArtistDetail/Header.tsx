import { memo, useState, useMemo, useRef } from 'react'
import { View, TouchableOpacity, ScrollView, Image, StyleSheet } from 'react-native'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'
import { useWindowSize } from '@/utils/hooks'
import { useStatusbarHeight } from '@/store/common/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { useIsWyArtistFollowed } from '@/store/user/hook'
import { addWyFollowedArtist, removeWyFollowedArtist } from '@/store/user/action'
import { type FollowedArtistInfo } from '@/store/user/state'
import SimilarArtistsModal, { type SimilarArtistsModalType } from './SimilarArtistsModal'
import { BorderWidths } from '@/theme'
import ListControlPanel from '@/components/ListControlPanel'
import ListHeaderBottomArea from '@/components/ListHeaderBottomArea'
import { SEARCH_BAR_EXTRA, LANDSCAPE_DESC_MAX_HEIGHT } from '@/components/listDetailHeaderLayout'

export const getArtistPic = (artist: any): string =>
  artist?.avatar ||
  artist?.cover ||
  artist?.picUrl ||
  artist?.singerPic ||
  (artist?.mid ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${artist.mid}.jpg` : '')

const HEADER_RATIO = 0.36

const LANDSCAPE_MIN_HEADER_HEIGHT = 260
const PORTRAIT_MIN_HEADER_HEIGHT = 320
const PANEL_AREA_PORTRAIT = 120
const PANEL_AREA_LANDSCAPE = 76

const AVATAR_SIZE = 110
const AVATAR_RADIUS = 12

interface Props {
  artist: any
  componentId: string
  activeTab: 'songs' | 'albums'
  source?: string
  songs: { sort: string; list?: any[] }
  albumViewMode: 'grid' | 'list'
  onTabChange: (tab: 'songs' | 'albums') => void
  onSortChange: (sort: 'hot' | 'time') => void
  onAlbumViewModeChange: (mode: 'grid' | 'list') => void
  onPlayAll: () => void
  onBatchOperate?: () => void
  onToggleSearch: () => void
  showSearchBar: boolean
  searchText: string
  onSearchTextChanged: (text: string) => void
  isFuzzySearch: boolean
  onToggleSearchMode: () => void
}

export default memo(
  ({
    artist,
    componentId,
    activeTab,
    source,
    songs,
    albumViewMode,
    onTabChange,
    onSortChange,
    onAlbumViewModeChange,
    onPlayAll,
    onBatchOperate,
    onToggleSearch,
    showSearchBar,
    searchText,
    onSearchTextChanged,
    isFuzzySearch,
    onToggleSearchMode,
  }: Props) => {
    const theme = useTheme()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()

    const similarArtistsModalRef = useRef<SimilarArtistsModalType>(null)
    const [isDescExpanded, setDescExpanded] = useState(false)
    const isFollowed = useIsWyArtistFollowed(artist?.id)
    const isLandscape = winWidth > winHeight
    const panelArea =
      (isLandscape ? PANEL_AREA_LANDSCAPE : PANEL_AREA_PORTRAIT) +
      (showSearchBar ? SEARCH_BAR_EXTRA : 0)
    const headerHeight = Math.max(
      Math.round(winHeight * HEADER_RATIO),
      (isLandscape ? LANDSCAPE_MIN_HEADER_HEIGHT : PORTRAIT_MIN_HEADER_HEIGHT) + panelArea
    )

    const artistName = artist?.name || ''
    const artistAlias = artist?.alias?.length ? artist.alias[0] : ''
    const description = artist?.briefDesc || ''
    const songCount = artist?.songNum ?? artist?.musicSize ?? 0
    const albumCount = artist?.albumSize ?? 0
    const artistPic = getArtistPic(artist)
    const toggleFollow = () => {
      if (!artist?.name) {
        toast('正在加载歌手信息，请稍后...')
        return
      }
      const newFollowState = !isFollowed
      wyApi
        .followSinger(String(artist?.id), newFollowState)
        .then(() => {
          toast(newFollowState ? '关注成功' : '取消关注成功')
          if (newFollowState) {
            const artistInfoForStore: FollowedArtistInfo = {
              id: artist?.id,
              name: artist?.name,
              alias: artist?.alias || null,
              albumSize: artist?.albumSize,
              picUrl: artist?.avatar,
              img1v1Url: artist?.avatar,
            }
            addWyFollowedArtist(artistInfoForStore)
          } else {
            removeWyFollowedArtist(artist?.id)
          }
        })
        .catch((err: any) => {
          toast(`操作失败: ${err.message}`)
        })
    }

    const truncatedDesc = useMemo(() => {
      if (!isDescExpanded && description.length > 75) {
        return description.substring(0, 75) + '...'
      }
      return description
    }, [description, isDescExpanded])

    return (
      <View style={styles.container}>
        <View
          style={[
            styles.content,
            {
              paddingTop: statusBarHeight + (isLandscape ? 8 : 16),
              height: headerHeight,
            },
          ]}
          pointerEvents="box-none"
        >
          <View
            style={[
              styles.mainRow,
              styles.infoCard,
              { backgroundColor: theme['c-surface'], borderColor: theme['c-surface-border'] },
            ]}
          >
            {artistPic ? (
              <View style={styles.avatarBox}>
                <Image source={{ uri: artistPic }} resizeMode="cover" style={styles.avatarImage} />
              </View>
            ) : null}

            <View style={styles.infoBox}>
              <View style={styles.nameRow}>
                <Text style={styles.name} size={24} color={theme['c-font-label']} numberOfLines={2}>
                  {artistName}
                </Text>
                {artist?.source !== 'tx' && artist?.source !== 'kg' && (
                  <TouchableOpacity style={styles.followButton} onPress={toggleFollow}>
                    <Icon
                      name={isFollowed ? 'love-filled' : 'love'}
                      color={isFollowed ? theme['c-liked'] : theme['c-font']}
                      size={16}
                    />
                    <Text size={12} color={theme['c-font']} style={{ marginLeft: 4 }}>
                      {isFollowed ? '已关注' : '关注'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
              {!!artistAlias && (
                <Text
                  style={styles.alias}
                  size={13}
                  color={theme['c-font-label']}
                  numberOfLines={1}
                >
                  {artistAlias}
                </Text>
              )}

              <View style={styles.statsRow}>
                {songCount > 0 && (
                  <Text size={12} color={theme['c-font-label']}>
                    歌曲 {songCount}
                  </Text>
                )}
                {albumCount > 0 && (
                  <Text size={12} color={theme['c-font-label']} style={{ marginLeft: 10 }}>
                    专辑 {albumCount}
                  </Text>
                )}
                {artist?.source !== 'kg' && (
                  <TouchableOpacity
                    activeOpacity={0.82}
                    style={styles.similarInline}
                    onPress={() =>
                      similarArtistsModalRef.current?.show({
                        id: artist?.mid || artist?.id,
                        name: artistName,
                        source: artist?.source,
                      })
                    }
                  >
                    <Text size={12} color={theme['c-font']} numberOfLines={1}>
                      相似歌手
                    </Text>
                    <Icon name="chevron-right" color={theme['c-font-label']} size={12} />
                  </TouchableOpacity>
                )}
              </View>

              {!!description && (
                <View style={[styles.descWrapper, isLandscape && styles.descWrapperLandscape]}>
                  <ScrollView nestedScrollEnabled={true}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => setDescExpanded(!isDescExpanded)}
                    >
                      <Text size={12} color={theme['c-font-label']}>
                        {truncatedDesc}
                      </Text>
                    </TouchableOpacity>
                  </ScrollView>
                </View>
              )}
            </View>
          </View>

          <ListHeaderBottomArea
            isLandscape={isLandscape}
            searchPlaceholder={activeTab === 'albums' ? '搜索专辑名称...' : undefined}
            showSearchBar={showSearchBar}
            searchText={searchText}
            onSearchTextChanged={onSearchTextChanged}
            isFuzzySearch={isFuzzySearch}
            onToggleSearchMode={onToggleSearchMode}
            panel={
              activeTab === 'songs' ? (
                <ListControlPanel
                  songCount={songCount > 0 ? songCount : (songs.list?.length ?? 0)}
                  onPlayAll={onPlayAll}
                  onBatchOperate={onBatchOperate}
                  onSearchPress={onToggleSearch}
                />
              ) : (
                <ListControlPanel
                  countText={albumCount > 0 ? `${albumCount} 张专辑` : undefined}
                  onPlayAll={onPlayAll}
                  onSearchPress={onToggleSearch}
                />
              )
            }
          />

          <View
            style={[styles.tabsArea, isLandscape && styles.tabsAreaLandscape]}
            pointerEvents="auto"
          >
            <View style={styles.tabsRow}>
              <View style={styles.tabs}>
                <TouchableOpacity style={styles.tab} onPress={() => onTabChange('songs')}>
                  <Text
                    style={[
                      styles.tabText,
                      {
                        borderBottomColor:
                          activeTab === 'songs' ? theme['c-primary-font-active'] : 'transparent',
                      },
                    ]}
                    color={activeTab === 'songs' ? theme['c-primary-font'] : theme['c-font']}
                  >
                    所有歌曲
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tab} onPress={() => onTabChange('albums')}>
                  <Text
                    style={[
                      styles.tabText,
                      {
                        borderBottomColor:
                          activeTab === 'albums' ? theme['c-primary-font-active'] : 'transparent',
                      },
                    ]}
                    color={activeTab === 'albums' ? theme['c-primary-font'] : theme['c-font']}
                  >
                    所有专辑
                  </Text>
                </TouchableOpacity>
              </View>
              {activeTab === 'songs' && source !== 'tx' && source !== 'kg' && (
                <View style={styles.sorts}>
                  <TouchableOpacity onPress={() => onSortChange('hot')} style={styles.sortBtn}>
                    <Text
                      style={[
                        styles.tabText,
                        {
                          borderBottomColor:
                            songs.sort === 'hot' ? theme['c-primary-font-active'] : 'transparent',
                        },
                      ]}
                      color={songs.sort === 'hot' ? theme['c-primary-font'] : theme['c-font']}
                    >
                      热门
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => onSortChange('time')} style={styles.sortBtn}>
                    <Text
                      style={[
                        styles.tabText,
                        {
                          borderBottomColor:
                            songs.sort === 'time' ? theme['c-primary-font-active'] : 'transparent',
                        },
                      ]}
                      color={songs.sort === 'time' ? theme['c-primary-font'] : theme['c-font']}
                    >
                      时间
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              {activeTab === 'albums' && (
                <View style={styles.viewModeContainer}>
                  <TouchableOpacity
                    style={styles.viewModeBtn}
                    onPress={() => onAlbumViewModeChange('grid')}
                  >
                    <Icon
                      name="album"
                      color={
                        albumViewMode === 'grid' ? theme['c-primary-font-active'] : theme['c-font']
                      }
                      size={18}
                    />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.viewModeBtn}
                    onPress={() => onAlbumViewModeChange('list')}
                  >
                    <Icon
                      name="menu"
                      color={
                        albumViewMode === 'list' ? theme['c-primary-font-active'] : theme['c-font']
                      }
                      size={18}
                    />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </View>

        <SimilarArtistsModal ref={similarArtistsModalRef} componentId={componentId} />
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
  infoCard: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  mainRow: {
    flex: 1,
    minHeight: AVATAR_SIZE,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  avatarBox: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_RADIUS,
    overflow: 'hidden',
    alignSelf: 'flex-end',
  },
  avatarImage: {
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
  alias: {
    marginTop: 4,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    flexWrap: 'wrap',
  },
  similarInline: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 10,
  },
  descWrapper: {
    flexShrink: 1,
    maxHeight: 80,
    marginTop: 12,
  },
  descWrapperLandscape: {
    maxHeight: LANDSCAPE_DESC_MAX_HEIGHT,
    marginTop: 8,
  },
  followButton: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    marginLeft: 10,
  },
  tabsArea: {
    marginTop: 14,
    paddingTop: 4,
    paddingBottom: 0,
  },
  tabsAreaLandscape: {
    marginTop: 8,
  },
  tabsRow: {
    paddingHorizontal: 0,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  tabs: {
    flexDirection: 'row',
  },
  tab: {
    paddingVertical: 10,
    paddingRight: 15,
  },
  viewModeContainer: {
    flexDirection: 'row',
  },
  viewModeBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  sorts: {
    flexDirection: 'row',
  },
  sortBtn: {
    paddingVertical: 10,
    paddingLeft: 15,
  },
  tabText: {
    paddingBottom: 3,
    borderBottomWidth: BorderWidths.normal3,
  },
})
