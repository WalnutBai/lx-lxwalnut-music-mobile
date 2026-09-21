import { useMemo, useRef, useImperativeHandle, forwardRef, useState, useEffect } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { useI18n } from '@/lang'
import Menu, { type MenuType, type Position, type Menus } from '@/components/common/Menu'
import { useSettingValue } from '@/store/setting/hook'
import { showPlaybackIdentity } from '@/utils/music'
import { pushMusicToXiaomiSpeaker } from '@/core/xiaomusic/push'
import * as playlistService from '@/core/xiaomusic/xiaomiPlaylistService'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
}

const initSelectInfo = {}

export interface PlayDetailMenuProps {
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
  const [playerDebugEnabled, setPlayerDebugEnabled] = useState(false)
  const menuShare = useSettingValue('menu.share')
  const menuPlayMV = useSettingValue('menu.playMV')
  const menuSongDetail = useSettingValue('menu.songDetail')
  const showPlaybackIdentitySetting = useSettingValue('debug.showPlaybackIdentity')
  // 与列表菜单（OnlineList/ListMenu、Mylist/MusicList/ListMenu）的「推送小爱」同款门控：配置了小米 Cookie 才显示
  const xiaomiCookie = useSettingValue('common.xiaomi_cookie')

  useEffect(() => {
    void AsyncStorage.getItem('debug_player_mode').then(value => {
      setPlayerDebugEnabled(value === 'true')
    })
  }, [visible])

  useImperativeHandle(ref, () => ({
    show(selectInfo, position) {
      selectInfoRef.current = selectInfo
      if (visible) {
        menuRef.current?.show(position)
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          menuRef.current?.show(position)
        })
      }
    },
  }), [visible])

  const menus = useMemo((): Menus => {
    const musicInfo = selectInfoRef.current.musicInfo
    const menuItems: Menus[number][] = []

    if (musicInfo?.source === 'local') {
      menuItems.push({ action: 'editTag', label: t('edit_metadata') })
      menuItems.push({ action: 'fileInfo', label: t('local_music_view_file_info') })
      if (showPlaybackIdentitySetting) menuItems.push({ action: 'playbackIdentity', label: '播放标识' })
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

    if (menuSongDetail) {
      menuItems.push({ action: 'musicSourceDetail', label: t('music_source_detail') })
    }
    menuItems.push({ action: 'similarSongs', label: '相似歌曲' })
    menuItems.push({ action: 'clearCache', label: t('clear_music_cache') })
    // 「推送小爱」：与列表上的小爱功能完全一致，仅在小爱功能可用（已配置小米 Cookie）时显示
    if (xiaomiCookie) menuItems.push({ action: 'pushToXiaomi', label: t('push_to_xiaomi_speaker') })
    if (showPlaybackIdentitySetting) menuItems.push({ action: 'playbackIdentity', label: '播放标识' })
    if (playerDebugEnabled) menuItems.push({ action: 'debugPlay', label: 'Debug 模式' })

    return menuItems
  }, [menuPlayMV, menuShare, menuSongDetail, showPlaybackIdentitySetting, playerDebugEnabled, xiaomiCookie, t])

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
      case 'clearCache':
        props.onClearCache(selectInfo)
        break
      // 与列表菜单的同名动作行为完全一致（OnlineList/ListMenu 的 fallback 分支）
      case 'pushToXiaomi':
        void pushMusicToXiaomiSpeaker(selectInfo.musicInfo)
        playlistService.setDirectSong(selectInfo.musicInfo)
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
      case 'playbackIdentity':
        showPlaybackIdentity(selectInfo.musicInfo)
        break
      default:
        break
    }
  }

  return visible ? (
    <Menu
      ref={menuRef}
      menus={menus}
      onPress={handleMenuPress}
      presentation="sheet"
      musicInfo={selectInfoRef.current.musicInfo}
    />
  ) : null
})
