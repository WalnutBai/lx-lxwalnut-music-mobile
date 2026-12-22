import { useMemo, useRef, useImperativeHandle, forwardRef, useState, useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useI18n } from '@/lang'
import Menu, { type MenuType, type Position, type Menus } from '@/components/common/Menu'
import TrackDossierPanel, { type TrackDossierPanelType } from './TrackDossierPanel'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import { toggleDislike, toggleFavorite } from '@/core/localRec'
import { skipCurrentIfDisliked } from '@/core/localRec/autoSkip'
import { useLocalDislikes, useLocalFavorites } from '@/core/localRec/hooks'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
}

const initSelectInfo = {}

interface PlayDetailMenuProps {
  onCopyName: (selectInfo: SelectInfo) => void
  onMusicSourceDetail: (selectInfo: SelectInfo) => void
  onSimilarSongs: (selectInfo: SelectInfo) => void
  onPlayMv: (selectInfo: SelectInfo) => void
  onClearCache: (selectInfo: SelectInfo) => void
  onDebugPlay: (selectInfo: SelectInfo) => void
  onEditTag: (selectInfo: SelectInfo) => void
  onFileInfo: (selectInfo: SelectInfo) => void
}

export interface PlayDetailMenuType {
  show: (selectInfo: SelectInfo, position: Position) => void
}

export type { Position }

export default forwardRef<PlayDetailMenuType, PlayDetailMenuProps>((props, ref) => {
  const t = useI18n()
  const [visible, setVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const selectInfoRef = useRef<SelectInfo>(initSelectInfo as SelectInfo)
  const trackDossierRef = useRef<TrackDossierPanelType>(null)
  const [playerDebugEnabled, setPlayerDebugEnabled] = useState(false)
  const [menuTick, setMenuTick] = useState(0)
  const menuShare = useSettingValue('menu.share')
  const menuPlayMV = useSettingValue('menu.playMV')
  const favorites = useLocalFavorites()
  const dislikes = useLocalDislikes()

  useEffect(() => {
    void AsyncStorage.getItem('debug_player_mode').then((value) => {
      setPlayerDebugEnabled(value === 'true')
    })
  }, [visible])

  useImperativeHandle(
    ref,
    () => ({
      show(selectInfo, position) {
        selectInfoRef.current = selectInfo
        setMenuTick((v) => v + 1)
        if (visible) {
          menuRef.current?.show(position)
        } else {
          setVisible(true)
          requestAnimationFrame(() => {
            menuRef.current?.show(position)
          })
        }
      },
    }),
    [visible]
  )

  const menus = useMemo((): Menus => {
    const musicInfo = selectInfoRef.current.musicInfo
    const menuItems: Menus[number][] = []

    if (musicInfo?.source === 'local') {
      const isFav = favorites.includes(musicInfo.id)
      const isDislike = dislikes.includes(musicInfo.id)
      menuItems.push({
        action: 'toggleFav',
        label: t(isFav ? 'local_music_menu_unfav' : 'local_music_menu_fav'),
      })
      menuItems.push({
        action: 'toggleDislike',
        label: t(isDislike ? 'local_music_menu_undislike' : 'local_music_menu_dislike'),
      })
      menuItems.push({ action: 'editTag', label: t('edit_metadata') })
      menuItems.push({ action: 'fileInfo', label: t('local_music_view_file_info') })
      if (playerDebugEnabled) menuItems.push({ action: 'debugPlay', label: 'Debug 模式' })
      return menuItems
    }

    if (menuShare) menuItems.push({ action: 'copyName', label: t('copy_name') })

    if (musicInfo?.source === 'wy' && musicInfo.meta.mv && menuPlayMV) {
      menuItems.push({ action: 'playMv', label: '播放MV' })
    }
    if (musicInfo?.source === 'tx' && musicInfo.meta.vid && menuPlayMV) {
      menuItems.push({ action: 'playMv', label: '播放MV' })
    }
    if (musicInfo?.source === 'kg' && menuPlayMV) {
      menuItems.push({ action: 'playMv', label: '播放MV' })
    }

    menuItems.push({ action: 'trackDossier', label: t('track_detail') })
    menuItems.push({ action: 'similarSongs', label: '相似歌曲' })
    menuItems.push({ action: 'clearCache', label: t('clear_music_cache') })
    if (playerDebugEnabled) menuItems.push({ action: 'debugPlay', label: 'Debug 模式' })

    return menuItems
  }, [menuTick, menuPlayMV, menuShare, playerDebugEnabled, favorites, dislikes, t])

  const handleMenuPress = ({ action }: (typeof menus)[number]) => {
    const selectInfo = selectInfoRef.current
    switch (action) {
      case 'copyName':
        props.onCopyName(selectInfo)
        break
      case 'playMv':
        props.onPlayMv(selectInfo)
        break
      case 'similarSongs':
        props.onSimilarSongs(selectInfo)
        break
      case 'musicSourceDetail':
        props.onMusicSourceDetail(selectInfo)
        break
      case 'trackDossier':
        trackDossierRef.current?.show(selectInfo.musicInfo)
        break
      case 'clearCache':
        props.onClearCache(selectInfo)
        break
      case 'pushToXiaomi':
        break
      case 'editTag':
        props.onEditTag(selectInfo)
        break
      case 'fileInfo':
        props.onFileInfo(selectInfo)
        break
      case 'debugPlay':
        props.onDebugPlay(selectInfo)
        break
      case 'toggleFav': {
        const added = toggleFavorite(selectInfo.musicInfo.id)
        toast(t(added ? 'local_home_fav_added' : 'local_home_fav_removed'))
        break
      }
      case 'toggleDislike': {
        const added = toggleDislike(selectInfo.musicInfo.id)
        toast(t(added ? 'local_home_dislike_added' : 'local_home_dislike_removed'))
        if (added) skipCurrentIfDisliked(selectInfo.musicInfo.id)
        break
      }
      default:
        break
    }
  }

  return (
    <>
      {visible ? (
        <Menu
          ref={menuRef}
          menus={menus}
          onPress={handleMenuPress}
          presentation="sheet"
          musicInfo={selectInfoRef.current.musicInfo}
        />
      ) : null}
      <TrackDossierPanel ref={trackDossierRef} />
    </>
  )
})
