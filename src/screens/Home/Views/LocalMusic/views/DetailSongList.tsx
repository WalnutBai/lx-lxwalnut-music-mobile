import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, FlatList, View, TouchableOpacity } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import MetadataEditModal, {
  type MetadataEditType,
  type MetadataEditProps,
} from '@/components/MetadataEditModal'
import { useTheme } from '@/store/theme/hook'
import { usePlayMusicInfo } from '@/store/player/hook'
import commonState from '@/store/common/state'
import { isHomeOnTop } from '@/screens/Home/Vertical/v3BackNav'
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import LocalSongRow, { ITEM_HEIGHT } from '../components/LocalSongRow'
import FileInfoModal, { type FileInfoModalType } from '../components/FileInfoModal'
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

export default ({
  title,
  songs,
  onBack,
}: {
  title: string
  songs: LocalSong[]
  onBack?: () => void
}) => {
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const appFontSize = useFontSize()
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
  const menuRef = useRef<MenuType>(null)
  const [menuSong, setMenuSong] = useState<LocalSong | null>(null)

  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const pageVisible =
        commonState.navActiveId === 'nav_local_music' || commonState.navActiveId === 'nav_love'
      if (!pageVisible) return false
      if (!isHomeOnTop()) return false
      if (onBackRef.current) {
        onBackRef.current()
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [])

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

  const getItemLayout = useCallback(
    (_, index: number) => ({ length: rowHeight, offset: rowHeight * index, index }),
    [rowHeight]
  )

  const renderItem = useCallback(
    ({ item, index }: { item: LocalSong; index: number }) => (
      <LocalSongRow
        song={item}
        active={playMusicInfo?.id === item.id}
        showAlbum
        pageScale={pageScale}
        rowHeight={pageScale > 1 ? rowHeight : undefined}
        onPress={() => handlePlay(index)}
        onShowMenu={(position) => handleShowMenu(item, position)}
      />
    ),
    [handlePlay, playMusicInfo, handleShowMenu, pageScale, rowHeight]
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
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 8,
          height: 44,
        }}
      >
        {onBack ? (
          <TouchableOpacity style={{ paddingHorizontal: 8, paddingVertical: 6 }} onPress={onBack}>
            <Icon name="chevron-left" color={theme['c-font']} size={20} />
          </TouchableOpacity>
        ) : null}
        <Text size={16} color={theme['c-font']} numberOfLines={1} style={{ flex: 1 }}>
          {title}
        </Text>
        <Text size={12} color={theme['c-font-label']} style={{ marginRight: 8 }}>
          {t('local_music_song_count', { count: songs.length })}
        </Text>
      </View>
      <FlatList
        scrollEventThrottle={16}
        data={songs}
        keyExtractor={(song) => song.id}
        renderItem={renderItem}
        maxToRenderPerBatch={4}
        windowSize={8}
        removeClippedSubviews={false}
        initialNumToRender={12}
        getItemLayout={getItemLayout}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        ListEmptyComponent={emptyComponent}
        extraData={playMusicInfo?.id}
      />
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={menuSong ? toMusicInfo(menuSong) : null}
      />
      <MetadataEditModal ref={metadataEditRef} onUpdate={handleUpdateMetadata} />
      <FileInfoModal ref={fileInfoModalRef} />
    </View>
  )
}
