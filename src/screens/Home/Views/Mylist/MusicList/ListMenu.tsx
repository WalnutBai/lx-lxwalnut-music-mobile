import { useRef, useImperativeHandle, forwardRef, useState, useEffect, useMemo } from 'react'
import { useI18n } from '@/lang'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import { hasDislike } from '@/core/dislikeList'
import { existsFile } from '@/utils/fs'
import { useSettingValue } from '@/store/setting/hook'
import { pushPlaylist } from '@/core/xiaomusic/xiaomiPlaylistService'
import { getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { toast } from '@/utils/tools'
import { LIST_IDS } from '@/config/constant'
import { showPlaybackIdentity } from '@/utils/music'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
  selectedList: LX.Music.MusicInfo[]
  index: number
  listId: string
  single: boolean
}
const initSelectInfo = {}

export interface ListMenuProps {
  // onPlay: (selectInfo: SelectInfo) => void
  onPlayLater: (selectInfo: SelectInfo) => void
  onAdd: (selectInfo: SelectInfo) => void
  onMove: (selectInfo: SelectInfo) => void
  onEditMetadata: (selectInfo: SelectInfo) => void
  onDownload: (selectInfo: SelectInfo) => void
  onCopyName: (selectInfo: SelectInfo) => void
  onChangePosition: (selectInfo: SelectInfo) => void
  onToggleSource: (selectInfo: SelectInfo) => void
  onMusicSourceDetail: (selectInfo: SelectInfo) => void
  onArtistDetail: (selectInfo: SelectInfo) => void
  onAlbumDetail: (selectInfo: SelectInfo) => void
  onSimilarSongs: (selectInfo: SelectInfo) => void
  onDislikeMusic: (selectInfo: SelectInfo) => void
  onRemove: (selectInfo: SelectInfo) => void
  onPlayMv: (selectInfo: SelectInfo) => void
  onClearCache: (selectInfo: SelectInfo) => void
}
export interface ListMenuType {
  show: (selectInfo: SelectInfo, position: Position) => void
}

export type { Position }

const getListName = (listId: string): string => {
  if (listId === listState.defaultList.id) return listState.defaultList.name
  if (listId === listState.loveList.id) return listState.loveList.name
  const userList = listState.userList.find((l) => l.id === listId)
  return userList?.name || ''
}

const hasEditMetadata = async (musicInfo: LX.Music.MusicInfo) => {
  if (musicInfo.source != 'local') return false
  return existsFile(musicInfo.meta.filePath)
}

export default forwardRef<ListMenuType, ListMenuProps>((props, ref) => {
  const t = useI18n()
  const [visible, setVisible] = useState(false)
  const menuRef = useRef<MenuType>(null)
  const [selectInfo, setSelectInfo] = useState<SelectInfo | null>(null)
  const [menus, setMenus] = useState<Menus>([])

  const menuPlayLater = useSettingValue('menu.playLater')
  const menuShare = useSettingValue('menu.share')
  const menuPlayMV = useSettingValue('menu.playMV')
  const menuSongDetail = useSettingValue('menu.songDetail')
  const menuDislike = useSettingValue('menu.dislike')
  const xiaomiCookie = useSettingValue('common.xiaomi_cookie')
  const showPlaybackIdentitySetting = useSettingValue('debug.showPlaybackIdentity')

  const menuSetting = useMemo(
    () => ({
      playLater: menuPlayLater,
      share: menuShare,
      playMV: menuPlayMV,
      songDetail: menuSongDetail,
      dislike: menuDislike,
    }),
    [menuPlayLater, menuShare, menuPlayMV, menuSongDetail, menuDislike]
  )

  useImperativeHandle(ref, () => ({
    show(info, position) {
      setSelectInfo(info)
      if (visible) {
        menuRef.current?.show(position)
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          menuRef.current?.show(position)
        })
      }
    },
  }))

  useEffect(() => {
    if (!selectInfo) return

    const buildMenu = async () => {
      const musicInfo = selectInfo.musicInfo
      const isTempList = selectInfo.listId === LIST_IDS.TEMP
      const menu: Menus[number][] = []

      if (isTempList) {
        // 播放列表：仅保留"稍后播放"、"分享歌曲"、"移除"
        if (menuSetting.playLater) menu.push({ action: 'playLater', label: t('play_later') })
        if (menuSetting.share) menu.push({ action: 'copyName', label: t('copy_name') })
        menu.push({ action: 'remove', label: t('delete') })
        setMenus(menu)
        return
      }

      if (menuSetting.playLater) menu.push({ action: 'playLater', label: t('play_later') })
      if (musicInfo.source != 'local') menu.push({ action: 'download', label: t('download') })
      menu.push({ action: 'add', label: t('add_to') })
      if (xiaomiCookie) menu.push({ action: 'pushToXiaomi', label: t('push_to_xiaomi_speaker') })
      menu.push({ action: 'move', label: t('move_to') })
      menu.push({ action: 'changePosition', label: t('change_position') })
      menu.push({ action: 'toggleSource', label: t('toggle_source') })
      if (menuSetting.share) menu.push({ action: 'copyName', label: t('copy_name') })
      if (menuSetting.songDetail) {
        menu.push({
          action: 'musicSourceDetail',
          disabled: musicInfo.source == 'local',
          label: t('music_source_detail'),
        })
      }

      if (musicInfo.source === 'wy') {
        menu.push({ action: 'artistDetail', label: t('artist_detail') })
        menu.push({ action: 'albumDetail', label: t('album_detail') })
        menu.push({ action: 'similarSongs', label: '相似歌曲' })
        if (musicInfo.meta.mv && menuSetting.playMV) {
          menu.push({ action: 'playMv', label: '播放MV' })
        }
      }

      if (musicInfo.source === 'tx') {
        menu.push({ action: 'artistDetail', label: t('artist_detail') })
        menu.push({ action: 'albumDetail', label: t('album_detail') })
        if (musicInfo.meta.vid && menuSetting.playMV) {
          menu.push({ action: 'playMv', label: '播放MV' })
        }
      }

      if (musicInfo.source === 'kg') {
        menu.push({ action: 'artistDetail', label: t('artist_detail') })
        menu.push({ action: 'albumDetail', label: t('album_detail') })
        if (menuSetting.playMV) {
          menu.push({ action: 'playMv', label: '播放MV' })
        }
      }

      if (menuSetting.dislike)
        menu.push({ action: 'dislike', disabled: hasDislike(musicInfo), label: t('dislike') })
      menu.push({ action: 'clearCache', label: t('clear_music_cache') })
      if (showPlaybackIdentitySetting) menu.push({ action: 'playbackIdentity', label: '播放标识' })
      menu.push({ action: 'remove', label: t('delete') })

      if (musicInfo.source == 'local') {
        const canEdit = await hasEditMetadata(musicInfo)
        menu.splice(3, 0, {
          action: 'editMetadata',
          disabled: !canEdit,
          label: t('edit_metadata'),
        })
      }
      setMenus(menu)
    }

    void buildMenu()
  }, [selectInfo, menuSetting, t, showPlaybackIdentitySetting])

  const handleMenuPress = ({ action }: (typeof menus)[number]) => {
    const info = selectInfo
    if (!info) return
    switch (action) {
      case 'playLater':
        props.onPlayLater(info)
        break
      case 'download':
        props.onDownload(info)
        break
      case 'add':
        props.onAdd(info)
        break
      case 'pushToXiaomi':
        getListMusics(info.listId).then((songs) => {
          pushPlaylist(songs, getListName(info.listId), info.index).catch((err) => {
            toast('推送失败: ' + (err?.message || String(err)))
          })
        })
        break
      case 'move':
        props.onMove(info)
        break
      case 'editMetadata':
        props.onEditMetadata(info)
        break
      case 'copyName':
        props.onCopyName(info)
        break
      case 'changePosition':
        props.onChangePosition(info)
        break
      case 'toggleSource':
        props.onToggleSource(info)
        break
      case 'artistDetail':
        props.onArtistDetail(info)
        break
      case 'albumDetail':
        props.onAlbumDetail(info)
        break
      case 'similarSongs':
        props.onSimilarSongs(info)
        break
      case 'dislike':
        props.onDislikeMusic(info)
        break
      case 'clearCache':
        props.onClearCache(info)
        break
      case 'musicSourceDetail':
        props.onMusicSourceDetail(info)
        break
      case 'playbackIdentity':
        showPlaybackIdentity(info.musicInfo)
        break
      case 'remove':
        props.onRemove(info)
        break
      case 'playMv':
        props.onPlayMv(info)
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
      musicInfo={selectInfo?.musicInfo}
    />
  ) : null
})
