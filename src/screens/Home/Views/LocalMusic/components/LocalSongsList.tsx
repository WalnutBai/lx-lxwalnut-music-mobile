import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, View, type StyleProp, type ViewStyle, type ListRenderItem } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import MetadataEditModal, {
  type MetadataEditType,
  type MetadataEditProps,
} from '@/components/MetadataEditModal'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import RowCard, { ROW_CARD } from '@/components/common/RowCard'
import ListItem from '@/components/OnlineList/ListItem'
import { useI18n } from '@/lang'
import { confirmDialog, getRowInfo, toast } from '@/utils/tools'
import { ITEM_HEIGHT } from './LocalSongRow'
import FileInfoModal, { type FileInfoModalType } from './FileInfoModal'
import { deleteLocalSongs, updateSongsMeta } from '../store'
import { playSongs, toMusicInfo } from '../utils'
import type { LocalSong } from '../types'
import { addPlayLater } from '@/core/player/playLater'
import { toggleDislike, toggleFavorite } from '@/core/localRec'
import { skipCurrentIfDisliked } from '@/core/localRec/autoSkip'
import { useLocalDislikes, useLocalFavorites } from '@/core/localRec/hooks'
import { useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useFontSize } from '@/store/common/hook'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import type { ReactNode } from 'react'

interface Props {
  songs: LocalSong[]
  showIndex?: boolean
  ListHeaderComponent?: ReactNode | null
  contentContainerStyle?: StyleProp<ViewStyle>
  extraData?: unknown
}

export default ({
  songs,
  showIndex = true,
  ListHeaderComponent,
  contentContainerStyle,
  extraData,
}: Props) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  const currentMusic = playMusicInfo.musicInfo
  const playingId = currentMusic
    ? 'progress' in currentMusic
      ? currentMusic.metadata.musicInfo.id
      : currentMusic.id
    : null
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const appFontSize = useFontSize()
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
  const CARD_ROW_GAP = 7
  const cellHeight = rowHeight + CARD_ROW_GAP
  const menuRef = useRef<MenuType>(null)
  const [menuSong, setMenuSong] = useState<LocalSong | null>(null)

  const handlePlay = useCallback(
    (index: number) => {
      void playSongs(songs, index)
    },
    [songs]
  )

  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const favorites = useLocalFavorites()
  const dislikes = useLocalDislikes()
  const menus: Menus = useMemo(
    () => [
      { action: 'playLater', label: t('play_later') },
      {
        action: 'fav',
        label:
          menuSong && favorites.includes(menuSong.id)
            ? t('local_music_menu_unfav')
            : t('local_music_menu_fav'),
      },
      {
        action: 'dislike',
        label:
          menuSong && dislikes.includes(menuSong.id)
            ? t('local_music_menu_undislike')
            : t('local_music_menu_dislike'),
      },
      { action: 'editMetadata', label: t('edit_metadata') },
      { action: 'fileInfo', label: t('local_music_view_file_info') },
      { action: 'remove', label: t('local_music_delete_local') },
    ],
    [t, menuSong, favorites, dislikes]
  )
  const handleShowMenu = useCallback((song: LocalSong, position: Position) => {
    setMenuSong(song)
    menuRef.current?.show(position)
  }, [])
  const metadataEditRef = useRef<MetadataEditType>(null)
  const editTargetRef = useRef<LocalSong | null>(null)
  const handleUpdateMetadata = useCallback<MetadataEditProps['onUpdate']>((info) => {
    const song = editTargetRef.current
    if (!song) return
    editTargetRef.current = null
    void updateSongsMeta([song.id], { name: info.name, singer: info.singer, album: info.albumName })
  }, [])
  const handleMenuPress = useCallback(
    (menu: { action: string }) => {
      if (menu.action === 'playLater' && menuSong) {
        addPlayLater([toMusicInfo(menuSong)])
      } else if (menu.action === 'fav' && menuSong) {
        const added = toggleFavorite(menuSong.id)
        toast(t(added ? 'local_home_fav_added' : 'local_home_fav_removed'))
      } else if (menu.action === 'dislike' && menuSong) {
        const added = toggleDislike(menuSong.id)
        toast(t(added ? 'local_home_dislike_added' : 'local_home_dislike_removed'))
        if (added) skipCurrentIfDisliked(menuSong.id)
      } else if (menu.action === 'editMetadata' && menuSong) {
        editTargetRef.current = menuSong
        metadataEditRef.current?.show(menuSong.path)
      } else if (menu.action === 'fileInfo' && menuSong) {
        fileInfoModalRef.current?.show(menuSong)
      } else if (menu.action === 'remove' && menuSong) {
        void confirmDialog({
          message: t('local_music_delete_local_confirm', { name: menuSong.name }),
          confirmButtonText: t('local_music_delete_local_btn'),
          cancelButtonText: t('cancel'),
        }).then(async (ok) => {
          if (!ok) return
          const n = await deleteLocalSongs([menuSong.id])
          if (n > 0) toast(t('local_music_delete_local_success'))
          else toast(t('local_music_delete_local_failed'), 'long')
        })
      }
    },
    [menuSong, t]
  )

  const displayItems = useMemo(
    () => songs.map((song) => toMusicInfo(song)) as unknown as LX.Music.MusicInfoOnline[],
    [songs]
  )
  const rowInfo = useMemo(() => getRowInfo('single'), [])

  const getItemLayout = useCallback(
    (_: unknown, index: number) => ({ length: cellHeight, offset: cellHeight * index, index }),
    [cellHeight]
  )

  const renderItem: ListRenderItem<LX.Music.MusicInfoOnline> = useCallback(
    ({ item, index }) => (
      <View
        style={{
          height: cellHeight,
          paddingHorizontal: ROW_CARD.insetX,
          paddingVertical: ROW_CARD.gap / 2,
        }}
      >
        <RowCard>
          <ListItem
            item={item}
            index={index}
            showIndex={showIndex}
            showCover
            playingId={playingId}
            rowInfo={rowInfo}
            height={rowHeight}
            onPress={(_item, idx) => handlePlay(idx)}
            onLongPress={() => {}}
            onShowMenu={(_item, idx, position) => {
              const song = songs[idx]
              if (song) handleShowMenu(song, position)
            }}
          />
        </RowCard>
      </View>
    ),
    [handlePlay, playingId, handleShowMenu, rowHeight, showIndex, cellHeight, songs, rowInfo]
  )

  const emptyComponent = useMemo(
    () => (
      <View style={{ alignItems: 'center', paddingTop: 60 }}>
        <Text color={theme['c-font-label']} size={14}>
          {t('local_music_empty_common')}
        </Text>
      </View>
    ),
    [theme, t]
  )

  return (
    <>
      <FlatList
        style={{ flex: 1 }}
        scrollEventThrottle={16}
        data={displayItems}
        keyExtractor={(song) => song.id}
        renderItem={renderItem}
        maxToRenderPerBatch={4}
        windowSize={8}
        removeClippedSubviews={false}
        initialNumToRender={12}
        getItemLayout={getItemLayout}
        ListHeaderComponent={ListHeaderComponent as any}
        contentContainerStyle={[{ paddingBottom: bottomSafePadding }, contentContainerStyle]}
        ListEmptyComponent={emptyComponent}
        extraData={playingId ?? extraData}
      />
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={
          menuSong
            ? {
                name: menuSong.name,
                singer: menuSong.singer,
                meta: {
                  picUrl: menuSong.picUrl || undefined,
                  albumName: menuSong.album || undefined,
                },
              }
            : null
        }
      />
      <MetadataEditModal ref={metadataEditRef} onUpdate={handleUpdateMetadata} />
      <FileInfoModal ref={fileInfoModalRef} />
    </>
  )
}
