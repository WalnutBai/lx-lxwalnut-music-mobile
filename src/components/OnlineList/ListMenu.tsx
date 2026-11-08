import { useMemo, useRef, useImperativeHandle, forwardRef, useState } from 'react'
import { useI18n } from '@/lang'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import { hasDislike } from '@/core/dislikeList'
import { useSettingValue } from '@/store/setting/hook.ts'
import { showPlaybackIdentity } from '@/utils/music'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfoOnline
  selectedList: LX.Music.MusicInfoOnline[]
  index: number
  single: boolean
}
const initSelectInfo = {}

export interface ListMenuProps {
  onPlay: (selectInfo: SelectInfo) => void
  onPlayLater: (selectInfo: SelectInfo) => void
  onAdd: (selectInfo: SelectInfo) => void
  onDownload: (selectInfo: SelectInfo) => void
  onCopyName: (selectInfo: SelectInfo) => void
  /* 下面这些在 `handleMenuPress` 里一直用到，但接口漏了声明（一直靠 any 混过去） */
  onLike: (selectInfo: SelectInfo) => void
  onArtistDetail: (selectInfo: SelectInfo) => void
  onAlbumDetail: (selectInfo: SelectInfo) => void
  onSimilarSongs: (selectInfo: SelectInfo) => void
  onMusicSourceDetail: (selectInfo: SelectInfo) => void
  onDislikeMusic: (selectInfo: SelectInfo) => void
  onPlayMv: (selectInfo: SelectInfo) => void
  onRemove?: (selectInfo: SelectInfo) => void
  onClearCache?: (selectInfo: SelectInfo) => void
  /**
   * ⚠️ 2026-11-07：本地列表（自建 / 收藏副本 / 试听）在歌单详情里打开时，
   * 歌曲菜单要保留「调整位置」和「换源」—— 旧版 `Mylist/MusicList/ListMenu` 本来就有，
   * 换成这套共用列表后漏掉了。传了回调才显示这两项。
   */
  onChangePosition?: (selectInfo: SelectInfo) => void
  onToggleSource?: (selectInfo: SelectInfo) => void
  listId?: string
  isCreator?: boolean
  isTempList?: boolean
}
export interface ListMenuType {
  show: (selectInfo: SelectInfo, position: Position) => void
}

export type { Position }

export default forwardRef<ListMenuType, ListMenuProps>((props: ListMenuProps, ref) => {
  const t = useI18n()
  const [visible, setVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo as SelectInfo)
  const [isDislikeMusic, setDislikeMusic] = useState(false)

  const menuSetting = {
    playLater: useSettingValue('menu.playLater'),
    addTo: useSettingValue('menu.addTo'),
    share: useSettingValue('menu.share'),
    playMV: useSettingValue('menu.playMV'),
    songDetail: useSettingValue('menu.songDetail'),
    dislike: useSettingValue('menu.dislike'),
  }
  const showPlaybackIdentitySetting = useSettingValue('debug.showPlaybackIdentity')

  useImperativeHandle(ref, () => ({
    show(newSelectInfo, position) {
      setSelectInfo(newSelectInfo)
      setDislikeMusic(hasDislike(newSelectInfo.musicInfo))
      if (visible) menuRef.current?.show(position)
      else {
        setVisible(true)
        requestAnimationFrame(() => {
          menuRef.current?.show(position)
        })
      }
    },
  }))

  const menus = useMemo(() => {
    const isTempList = props.isTempList
    const menu = []
    if (isTempList) {
      if (menuSetting.playLater) menu.push({ action: 'playLater', label: t('play_later') })
      if (menuSetting.share) menu.push({ action: 'copyName', label: t('copy_name') })
      menu.push({ action: 'remove', label: t('delete') })
      return menu
    }

    if (menuSetting.playLater) menu.push({ action: 'playLater', label: t('play_later') })
    menu.push({ action: 'download', label: t('download') })
    menu.push({ action: 'add', label: t('add_to') })
    // 本地列表专属：调整位置 / 换源（旧版列表菜单里就有，共用后补回来）
    if (props.onChangePosition) menu.push({ action: 'changePosition', label: t('change_position') })
    if (props.onToggleSource) menu.push({ action: 'toggleSource', label: t('toggle_source') })
    if (menuSetting.share) menu.push({ action: 'copyName', label: t('copy_name') })

    const wyMenuItems = []
    if (selectInfo.musicInfo?.source === 'wy') {
      wyMenuItems.push(
        { action: 'artistDetail', label: t('artist_detail') },
        { action: 'albumDetail', label: t('album_detail') },
        { action: 'similarSongs', label: '相似歌曲' }
      )
      if (selectInfo.musicInfo.meta.mv && menuSetting.playMV) {
        wyMenuItems.push({ action: 'playMv', label: '播放MV' })
      }
    }

    if (selectInfo.musicInfo?.source === 'tx') {
      wyMenuItems.push(
        { action: 'artistDetail', label: t('artist_detail') },
        { action: 'albumDetail', label: t('album_detail') }
      )
      if (selectInfo.musicInfo.meta.vid && menuSetting.playMV) {
        wyMenuItems.push({ action: 'playMv', label: '播放MV' })
      }
    }

    if (selectInfo.musicInfo?.source === 'kg') {
      wyMenuItems.push(
        { action: 'artistDetail', label: t('artist_detail') },
        { action: 'albumDetail', label: t('album_detail') }
      )
      if (menuSetting.playMV) {
        wyMenuItems.push({ action: 'playMv', label: '播放MV' })
      }
    }

    const remainingMenu = []
    if (menuSetting.songDetail)
      remainingMenu.push({ action: 'musicSourceDetail', label: t('music_source_detail') })
    if (menuSetting.dislike)
      remainingMenu.push({ action: 'dislike', label: t('dislike'), disabled: isDislikeMusic })
    remainingMenu.push({ action: 'clearCache', label: t('clear_music_cache') })

    remainingMenu.push({ action: 'remove', label: t('delete') })

    if (showPlaybackIdentitySetting && selectInfo.musicInfo) {
      remainingMenu.push({ action: 'playbackIdentity', label: '播放标识' })
    }

    return [...menu, ...wyMenuItems, ...remainingMenu]
  }, [
    t,
    isDislikeMusic,
    selectInfo,
    menuSetting,
    props.isCreator,
    props.onChangePosition,
    props.onToggleSource,
    showPlaybackIdentitySetting,
  ])
  const handleMenuPress = ({ action }: (typeof menus)[number]) => {
    switch (action) {
      case 'play':
        props.onPlay(selectInfo)
        break
      case 'like':
        props.onLike(selectInfo)
        break
      case 'playLater':
        props.onPlayLater(selectInfo)
        break
      case 'download':
        props.onDownload(selectInfo)
        break
      case 'add':
        props.onAdd(selectInfo)
        break
      case 'changePosition':
        props.onChangePosition?.(selectInfo)
        break
      case 'toggleSource':
        props.onToggleSource?.(selectInfo)
        break
      case 'copyName':
        props.onCopyName(selectInfo)
        break
      case 'artistDetail':
        props.onArtistDetail(selectInfo)
        break
      case 'albumDetail':
        props.onAlbumDetail(selectInfo)
        break
      case 'similarSongs':
        props.onSimilarSongs(selectInfo)
        break
      case 'musicSourceDetail':
        props.onMusicSourceDetail(selectInfo)
        break
      case 'playbackIdentity':
        showPlaybackIdentity(selectInfo.musicInfo)
        break
      case 'dislike':
        props.onDislikeMusic(selectInfo)
        break
      case 'playMv':
        props.onPlayMv(selectInfo)
        break
      case 'remove':
        props.onRemove?.(selectInfo)
        break
      case 'clearCache':
        props.onClearCache?.(selectInfo)
        break
      default:
        break
    }
  }

  return (
    <Menu
      ref={menuRef}
      menus={menus}
      onPress={handleMenuPress}
      presentation="sheet"
      musicInfo={selectInfo.musicInfo}
    />
  )
})
