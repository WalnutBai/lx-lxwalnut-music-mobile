// 通用分类歌曲详情页（文件夹 / 专辑 / 歌手详情共用）
// 点击任意单曲 → 自动把当前分类全部歌曲设为播放队列（无「全部播放」按钮，后台队列逻辑保留）
// 单曲行更多菜单（复用 Menu 组件）含「文件信息 / 本地删除」
// 系统侧滑/返回键 → 返回上一级列表（拦截并消费事件，避免触发 App 级「再按一次退出」）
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
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import LocalSongRow, { ITEM_HEIGHT } from '../components/LocalSongRow'
import FileInfoModal, { type FileInfoModalType } from '../components/FileInfoModal'
import { deleteLocalSongs, updateSongsMeta } from '../store'
import { playSongs, toMusicInfo } from '../utils'
import type { LocalSong } from '../types'
import { addTempPlayList } from '@/core/player/tempPlayList'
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
  // Dock 滚动折叠（X3）：只转发纵向滚动；无 Provider 时返回 undefined，零开销
  // Dock 折叠已删除（2026-10-30），原先为折叠接的 onScroll 转发一并移除
  const t = useI18n()
  const playMusicInfo = usePlayMusicInfo()
  // 整页等比（基准 = 用户手机横屏实测 869dp，见 getPageScale）：
  // 手机（≤869dp）k=1 行高/行内尺寸与原版逐像素一致；车机/投屏整页同乘 k
  const { width: windowW } = useWindowSize()
  const pageScale = getPageScale(windowW)
  const appFontSize = useFontSize()
  const rowHeight =
    pageScale > 1 ? Math.round(LIST_ITEM_HEIGHT * pageScale * appFontSize) : ITEM_HEIGHT
  // 单曲更多菜单
  const menuRef = useRef<MenuType>(null)
  const [menuSong, setMenuSong] = useState<LocalSong | null>(null)

  // 系统侧滑/返回键 → 返回上一级列表（LocalMusic 不在导航栈，不拦截会触发 App 级退出确认）
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      // ⚠️ 页面判定（2026-09-27）：本详情页有两个宿主 —— 主页 nav_local_music 页，以及
      // 新版「我的列表」里打开的「本地音乐」卡片（nav_love 页内）。宿主页是 PagerView
      // 常驻、不卸载的，用户打开本页后横滑到别的页，handler 仍注册着且注册时间晚（LIFO
      // 先执行），会抢走别的页的返回事件。可见页不是宿主页之一就一律不消费。
      const pageVisible =
        commonState.navActiveId === 'nav_local_music' || commonState.navActiveId === 'nav_love'
      if (!pageVisible) return false
      // 若有其他屏幕在栈顶（如 PlayDetail），交给 RNN 默认 pop，不抢第一次返回
      if (commonState.componentIds.length > 1) return false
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
      // 点击单曲 → 自动把当前分类（本详情页）全部歌曲载入播放队列
      void playSongs(songs, index)
    },
    [songs]
  )

  // 单曲更多菜单：编辑标签 / 文件信息 / 本地删除
  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const menus: Menus = useMemo(
    () => [
      { action: 'playLater', label: t('play_later') },
      { action: 'editMetadata', label: t('edit_metadata') },
      { action: 'fileInfo', label: t('local_music_view_file_info') },
      { action: 'remove', label: t('local_music_delete_local') },
    ],
    [t]
  )
  const handleShowMenu = useCallback((song: LocalSong, position: Position) => {
    setMenuSong(song)
    menuRef.current?.show(position)
  }, [])
  // 编辑标签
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
        addTempPlayList([{ listId: null, musicInfo: toMusicInfo(menuSong) }])
        toast('已添加到稍后播放')
      } else if (menu.action === 'editMetadata' && menuSong) {
        editTargetRef.current = menuSong
        metadataEditRef.current?.show(menuSong.path)
      } else if (menu.action === 'fileInfo' && menuSong) {
        fileInfoModalRef.current?.show(menuSong)
      } else if (menu.action === 'remove' && menuSong) {
        // 本地删除：确认后真正删除本地文件，删除成功才从曲库移除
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
        removeClippedSubviews={true}
        initialNumToRender={12}
        getItemLayout={getItemLayout}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        ListEmptyComponent={emptyComponent}
        extraData={playMusicInfo?.id}
      />
      {/* 单曲更多菜单 */}
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={menuSong ? toMusicInfo(menuSong) : null}
      />
      {/* 编辑标签弹窗 */}
      <MetadataEditModal ref={metadataEditRef} onUpdate={handleUpdateMetadata} />
      {/* 文件信息弹窗 */}
      <FileInfoModal ref={fileInfoModalRef} />
    </View>
  )
}
