import { memo, useRef } from 'react'
import { View, TouchableOpacity, StyleSheet } from 'react-native'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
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
import PlaylistInfoCard from '@/components/PlaylistInfoCard'
import DetailSearchBar from '@/components/DetailSearchBar'
import { DetailHeader } from '@/screens/SonglistDetail/DetailPageFrame'
import { SOURCE_BRAND_COLORS } from '@/config/constant'
import { useI18n } from '@/lang'
import { SelectionActionChips } from '@/components/Selection/SelectionContext'

export const getArtistPic = (artist: any): string =>
  artist?.avatar ||
  artist?.cover ||
  artist?.picUrl ||
  artist?.singerPic ||
  (artist?.mid ? `https://y.gtimg.cn/music/photo_new/T001R500x500M000${artist.mid}.jpg` : '')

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
    const surface = useSurface()
    const t = useI18n()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()

    const similarArtistsModalRef = useRef<SimilarArtistsModalType>(null)
    const isFollowed = useIsWyArtistFollowed(artist?.id)
    const isLandscape = winWidth > winHeight

    const artistName = artist?.name || ''
    const description = artist?.briefDesc || ''
    const songCount = artist?.songNum ?? artist?.musicSize ?? 0
    const albumCount = artist?.albumSize ?? 0
    const artistPic = getArtistPic(artist)
    const platformName = source && SOURCE_BRAND_COLORS[source] ? t(`source_real_${source}`) : ''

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

    const statsRow = (
      <>
        {songCount > 0 ? (
          <Text size={12} color={theme['c-font-label']}>
            歌曲 {songCount}
          </Text>
        ) : null}
        {albumCount > 0 ? (
          <Text size={12} color={theme['c-font-label']} style={styles.statGap}>
            专辑 {albumCount}
          </Text>
        ) : null}
        {source !== 'kg' ? (
          <TouchableOpacity
            activeOpacity={0.82}
            style={styles.similarInline}
            onPress={() =>
              similarArtistsModalRef.current?.show({
                // `artist` is the raw API object and carries no source field, so the page-level
                // source has to be used. Falling back to 'wy' would let a QQ artist page ask
                // NetEase for similar artists with a QQ artistMid and get a 400 parameter error.
                id: source === 'tx' ? artist?.mid || artist?.id : artist?.id || artist?.mid,
                name: artistName,
                source,
              })
            }
          >
            <Text size={12} color={theme['c-font']} numberOfLines={1}>
              相似歌手
            </Text>
            <Icon name="chevron-right" color={theme['c-font-label']} size={12} />
          </TouchableOpacity>
        ) : null}
      </>
    )

    const panel =
      activeTab === 'songs' ? (
        <ListControlPanel
          songCount={songCount > 0 ? songCount : (songs.list?.length ?? 0)}
          onPlayAll={onPlayAll}
          /*
            2026-11-05 user requirement: drop the "follow" heart in the top-right corner and
            move it down into "collect artist". It calls the same platform endpoint (NetEase
            `artist/sub|unsub`, i.e. `wyApi.followSinger`), so collecting an artist matches how
            playlists and albums are collected.
          */
          onCollect={source === 'wy' ? toggleFollow : undefined}
          collectLabel={isFollowed ? '已收藏' : '收藏歌手'}
          isCollected={isFollowed}
          onBatchOperate={onBatchOperate}
          onSearchPress={onToggleSearch}
        />
      ) : (
        <ListControlPanel
          countText={albumCount > 0 ? `${albumCount} 张专辑` : undefined}
          onPlayAll={onPlayAll}
          /* Same as above: the album tab keeps collect-artist too (an artist-level action,
             independent of the active tab) */
          onCollect={source === 'wy' ? toggleFollow : undefined}
          collectLabel={isFollowed ? '已收藏' : '收藏歌手'}
          isCollected={isFollowed}
          onSearchPress={onToggleSearch}
        />
      )

    const tabs = (
      <View
        style={[
          styles.tabsCard,
          { backgroundColor: surface.surface, borderColor: surface.border },
        ]}
      >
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
        {activeTab === 'songs' && source !== 'tx' && source !== 'kg' ? (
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
        ) : null}
        {activeTab === 'albums' ? (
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
        ) : null}
      </View>
    )

    return (
      <View style={styles.container}>
        <DetailHeader
          paddingTop={statusBarHeight}
          search={
            <DetailSearchBar
              placeholder={activeTab === 'albums' ? '搜索专辑名称' : '搜索歌手歌曲'}
              value={searchText}
              onChangeText={onSearchTextChanged}
            />
          }
          isLandscape={isLandscape}
          showSearchBar={showSearchBar}
          searchText={searchText}
          onSearchTextChanged={onSearchTextChanged}
          searchPlaceholder={activeTab === 'albums' ? '搜索专辑名称...' : undefined}
          card={
            <PlaylistInfoCard
              name={artistName}
              cover={artistPic}
              platformName={platformName || undefined}
              platformColor={source ? SOURCE_BRAND_COLORS[source] : undefined}
              desc={description}
              isLandscape={isLandscape}
                stats={statsRow}
            />
          }
          panel={panel}
          extra={
            <>
              <SelectionActionChips />
              {tabs}
            </>
          }
        />
        <SimilarArtistsModal ref={similarArtistsModalRef} componentId={componentId} />
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    width: '100%',
  },
  statGap: {
    marginLeft: 10,
  },
  similarInline: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 10,
  },
  tabsCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  tabs: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tab: {
    paddingVertical: 10,
    paddingRight: 15,
  },
  viewModeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewModeBtn: {
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  sorts: {
    flexDirection: 'row',
    alignItems: 'center',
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
