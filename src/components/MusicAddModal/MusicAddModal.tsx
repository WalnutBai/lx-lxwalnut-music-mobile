import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import { toast } from '@/utils/tools'
import List from './List'
import AddMusicPanel from './AddMusicPanelV2'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import Text from '@/components/common/Text'
import settingAction from '@/store/setting/action'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import {
  addSongToPlaylist as addKgSongToPlaylist,
  removeSongsFromPlaylist as removeKgSongsFromPlaylist,
} from '@/utils/musicSdk/kg/utils/api'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import { Pressable, View } from 'react-native'
import {
  addWyLikedSong,
  removeWyLikedSong,
  updateWySubscribedPlaylistTrackCount,
  addTxLikedSong,
} from '@/store/user/action.ts'
import { clearListDetailCache } from '@/core/songlist.ts'
import { useWySubscribedPlaylists, useWyUid } from '@/store/user/hook.ts'
import { log } from '@/utils/log'
import { useSettingValue } from '@/store/setting/hook'

const PLATFORM_OPTIONS = [
  { id: 'local', label: '本地歌单' },
  { id: 'wy', label: '网易歌单' },
  { id: 'tx', label: 'QQ歌单' },
  { id: 'kg', label: '酷狗歌单' },
] as const

const POSITION_OPTIONS = [
  { id: 'top', label: '顶部' },
  { id: 'bottom', label: '底部' },
]

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo | null
  listId: string
  isMove: boolean
}

const initSelectInfo = {}

export interface MusicAddModalProps {
  onAdded?: () => void
}

export interface MusicAddModalType {
  show: (info: SelectInfo) => void
}

export default forwardRef<MusicAddModalType, MusicAddModalProps>(({ onAdded }, ref) => {
  const t = useI18n()
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const [targetList, setTargetList] = useState<LX.List.MyListInfo | null>(null)
  const [multi, setMulti] = useState(false)
  const [selectedLists, setSelectedLists] = useState<LX.List.MyListInfo[]>([])
  const addMusicLocationType = useSettingValue('list.addMusicLocationType')
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo as SelectInfo)
  const [playlistType, setPlaylistType] = useState<'local' | 'wy' | 'tx' | 'kg'>('local')
  const { ak, s } = useAk()
  const { height: windowHeight } = useWindowSize()
  const { keyboardShown, keyboardHeight } = useKeyboard()
  const [listHeight, setListHeight] = useState(0)
  const sheetHeight = useMemo(() => {
    const chrome = s(304)
    const body = listHeight > 0 ? listHeight : s(232)
    return Math.min(Math.floor(windowHeight * 0.86), chrome + body)
  }, [listHeight, s, windowHeight])

  const panelHeight = useMemo(() => {
    if (!keyboardShown) return sheetHeight
    const limit = Math.max(s(320), windowHeight - keyboardHeight)
    return Math.min(sheetHeight, limit)
  }, [keyboardShown, keyboardHeight, s, sheetHeight, windowHeight])
  // The list fills whatever the fixed sheet leaves after grip / title / search / chips / footer.
  const listMaxHeight = Math.max(s(160), sheetHeight - s(280))
  const subscribedPlaylists = useWySubscribedPlaylists()
  const wyUid = useWyUid()
  const kgCookie = useSettingValue('common.kg_cookie')

  useEffect(() => {
    getPlaylistType().then((v) => setPlaylistType(v as 'local' | 'wy' | 'tx' | 'kg'))
  }, [])

  const handlePlaylistTypeChange = (type: 'local' | 'wy' | 'tx' | 'kg') => {
    setPlaylistType(type)
    void savePlaylistType(type as 'local' | 'wy' | 'tx')
  }

  useImperativeHandle(ref, () => ({
    show(selectInfo) {
      setSelectInfo(selectInfo)
      setTargetList(null)
      setMulti(false)
      setSelectedLists([])
      requestAnimationFrame(() => {
        sheetRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    requestAnimationFrame(() => {
      setTargetList(null)
      setMulti(false)
      setSelectedLists([])
      setSelectInfo({ ...selectInfo, musicInfo: null })
    })
  }

  const confirmLists = (lists: LX.List.MyListInfo[]) => {
    if (!lists.length) return
    sheetRef.current?.setVisible(false)
    for (const item of lists) handleSelect(item)
  }

  const handleListPress = (info: LX.List.MyListInfo) => {
    if (!multi) {
      confirmLists([info])
      return
    }
    setSelectedLists((prev) =>
      prev.some((p) => String(p.id) === String(info.id))
        ? prev.filter((p) => String(p.id) !== String(info.id))
        : [...prev, info]
    )
  }

  const handleSelect = (listInfo: LX.List.MyListInfo) => {
    const { musicInfo, listId: fromListId, isMove } = selectInfo

    if (playlistType === 'wy') {
      if (!musicInfo) {
        log.error('LIBRARY song_add_failed platform=wy stage=validate reason=invalid_param')
        return
      }

      const songId = String(musicInfo.meta.songId)
      if (!songId || !/^\d+$/.test(songId)) {
        log.error(
          `LIBRARY song_add_failed platform=wy stage=validate songId=${songId} reason=invalid_param`
        )
        toast('该歌曲不支持添加到网易云歌单（ID格式不兼容）')
        return
      }

      const toListId = String(listInfo.id)
      if (toListId.startsWith('tx__')) {
        log.error(
          `LIBRARY song_add_failed platform=wy stage=validate listId=${toListId} reason=invalid_param`
        )
        toast('目标歌单 ID 格式错误，请选择网易云歌单')
        return
      }

      const sourcePlaylist = subscribedPlaylists.find((p) => `wy__${p.id}` === fromListId)
      const isLikedPlaylist = (name: string) => name.endsWith('喜欢的音乐')

      if (isMove) {
        wyApi
          .manipulatePlaylistTracks('add', toListId, [songId])
          .then(() => {
            if (isLikedPlaylist(listInfo.name)) {
              addWyLikedSong(songId)
            }
            const sourcePlaylistId = fromListId.replace('wy__', '')
            clearListDetailCache('wy', toListId)
            global.app_event.playlist_updated({ source: 'wy', listId: toListId })
            return wyApi.manipulatePlaylistTracks('del', sourcePlaylistId, [songId])
          })
          .then(() => {
            if (isLikedPlaylist(sourcePlaylist?.name || '')) {
              removeWyLikedSong(songId)
            }
            onAdded?.()
            toast(t('list_edit_action_tip_move_success'))
            updateWySubscribedPlaylistTrackCount(toListId, 1)
            const sourcePlaylistId = fromListId.replace('wy__', '')
            updateWySubscribedPlaylistTrackCount(sourcePlaylistId, -1)
            clearListDetailCache('wy', sourcePlaylistId)
            global.app_event.playlist_updated({ source: 'wy', listId: sourcePlaylistId })
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_move_failed platform=wy listId=${toListId} songId=${songId} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_move_failed'))
          })
      } else {
        wyApi
          .manipulatePlaylistTracks('add', toListId, [songId])
          .then(() => {
            if (isLikedPlaylist(listInfo.name)) {
              addWyLikedSong(songId)
            }
            onAdded?.()
            toast(t('list_edit_action_tip_add_success'))
            updateWySubscribedPlaylistTrackCount(toListId, 1)
            clearListDetailCache('wy', toListId)
            global.app_event.playlist_updated({ source: 'wy', listId: toListId })
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_add_failed platform=wy listId=${toListId} songId=${songId} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_add_failed'))
          })
      }
      return
    }

    if (playlistType === 'tx') {
      if (!musicInfo) {
        log.error('LIBRARY song_add_failed platform=tx stage=validate reason=invalid_param')
        return
      }

      if (musicInfo.source !== 'tx') {
        log.error(
          `LIBRARY song_add_failed platform=tx source=${musicInfo.source} stage=validate reason=unsupported`
        )
        toast('QQ歌单只能添加QQ音乐的歌曲，不支持跨平台添加')
        return
      }

      const txNumericId = musicInfo.meta.songId ?? (musicInfo.meta as any).id
      const songMid =
        txNumericId != null && /^\d+$/.test(String(txNumericId))
          ? String(txNumericId)
          : (musicInfo.meta as any).mid || musicInfo.meta.songId
      if (!songMid) {
        log.error('LIBRARY song_add_failed platform=tx stage=validate reason=invalid_param')
        toast('歌曲 mid 为空，无法添加')
        return
      }

      const toListId = String(listInfo.id).replace('tx__', '')
      if (!toListId || toListId === String(listInfo.id)) {
        log.error(
          `LIBRARY song_add_failed platform=tx stage=validate listId=${listInfo.id} reason=invalid_param`
        )
        toast('目标歌单 ID 格式错误，请选择 QQ 歌单')
        return
      }

      if (isMove) {
        const sourcePlaylistId = fromListId.replace('tx__', '')
        txApi
          .addSongToPlaylist(toListId, [String(songMid)])
          .then(() => {
            if ((listInfo as any).dirid === 201) {
              const txSongId = (musicInfo.meta as any).id
              const isNumericId = txSongId && /^\d+$/.test(String(txSongId))
              const likeKey = isNumericId ? String(txSongId) : songMid
              addTxLikedSong(likeKey)
            }
            clearListDetailCache('tx', toListId)
            global.app_event.playlist_updated({ source: 'tx', listId: toListId })
            return txApi.removeSongFromPlaylist(sourcePlaylistId, [String(songMid)])
          })
          .then(() => {
            onAdded?.()
            toast(t('list_edit_action_tip_move_success'))
            clearListDetailCache('tx', sourcePlaylistId)
            global.app_event.playlist_updated({ source: 'tx', listId: sourcePlaylistId })
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_move_failed platform=tx listId=${toListId} songId=${songMid} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_move_failed'))
          })
      } else {
        txApi
          .addSongToPlaylist(toListId, [String(songMid)])
          .then(() => {
            if ((listInfo as any).dirid === 201) {
              const txSongId = (musicInfo.meta as any).id
              const isNumericId = txSongId && /^\d+$/.test(String(txSongId))
              const likeKey = isNumericId ? String(txSongId) : songMid
              addTxLikedSong(likeKey)
            }
            onAdded?.()
            toast(t('list_edit_action_tip_add_success'))
            global.app_event.playlist_updated({ source: 'tx', listId: toListId })
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_add_failed platform=tx listId=${toListId} songId=${songMid} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_add_failed'))
          })
      }
      return
    }

    if (playlistType === 'kg') {
      if (!musicInfo) {
        log.error('LIBRARY song_add_failed platform=kg stage=validate reason=invalid_param')
        return
      }

      const toListId = (listInfo as any).listid || Number(String(listInfo.id).replace('kg__', ''))
      if (!toListId || isNaN(toListId)) {
        log.error(
          `LIBRARY song_add_failed platform=kg stage=validate listId=${listInfo.id} reason=invalid_param`
        )
        toast('歌单ID格式错误')
        return
      }

      if (!kgCookie) {
        toast('请先登录酷狗音乐')
        return
      }

      const songName = musicInfo.name || ''
      const songHash = (musicInfo.meta as any)?.hash || ''
      const albumId = (musicInfo.meta as any)?.albumId || 0
      const mixsongid =
        Number((musicInfo.meta as any)?.mixSongId) || Number(musicInfo.meta?.songId) || 0

      if (isMove) {
        const sourcePlaylistId = fromListId.replace('kg__', '')
        addKgSongToPlaylist(kgCookie, toListId, {
          name: songName,
          hash: songHash,
          album_id: albumId,
          mixsongid,
        })
          .then((result) => {
            if (result.success) {
              clearListDetailCache('kg', toListId)
              global.app_event.playlist_updated({ source: 'kg', listId: toListId })
              return removeKgSongsFromPlaylist(kgCookie, Number(sourcePlaylistId), [songHash])
            } else {
              throw new Error(result.message || t('list_edit_action_tip_move_failed'))
            }
          })
          .then((result) => {
            if (result?.success) {
              onAdded?.()
              toast(t('list_edit_action_tip_move_success'))
              clearListDetailCache('kg', sourcePlaylistId)
              global.app_event.playlist_updated({ source: 'kg', listId: sourcePlaylistId })
            } else {
              toast(result?.message || t('list_edit_action_tip_move_failed'))
            }
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_move_failed platform=kg listId=${sourcePlaylistId} songId=${songHash} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_move_failed'))
          })
      } else {
        addKgSongToPlaylist(kgCookie, toListId, {
          name: songName,
          hash: songHash,
          album_id: albumId,
          mixsongid,
        })
          .then((result) => {
            if (result.success) {
              onAdded?.()
              toast(t('list_edit_action_tip_add_success'))
              const globalCollectionId = String(listInfo.id).replace('kg__', '')
              clearListDetailCache('kg', globalCollectionId)
              const newCover = (result as any).song?.cover
                ? (result as any).song.cover.replace('{size}', '400')
                : undefined
              global.app_event.playlist_updated({
                source: 'kg',
                listId: globalCollectionId,
                addedSong: (result as any).song,
                newCover,
              })
            } else {
              log.error(
                `LIBRARY song_add_failed platform=kg listId=${toListId} reason=${result.message || 'unknown'}`
              )
              toast(result.message || t('list_edit_action_tip_add_failed'))
            }
          })
          .catch((err: any) => {
            log.error(
              `LIBRARY song_add_failed platform=kg listId=${toListId} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_add_failed'))
          })
      }
      return
    }

    if (selectInfo.isMove) {
      void moveListMusics(
        selectInfo.listId,
        listInfo.id,
        [selectInfo.musicInfo!],
        settingState.setting['list.addMusicLocationType']
      )
        .then(() => {
          onAdded?.()
          toast(t('list_edit_action_tip_move_success'))
        })
        .catch(() => {
          toast(t('list_edit_action_tip_move_failed'))
        })
    } else {
      void addListMusics(
        listInfo.id,
        [selectInfo.musicInfo!],
        settingState.setting['list.addMusicLocationType']
      )
        .then(() => {
          onAdded?.()
          toast(t('list_edit_action_tip_add_success'))
        })
        .catch(() => {
          toast(t('list_edit_action_tip_add_failed'))
        })
    }
  }

  const handleClose = () => {
    sheetRef.current?.setVisible(false)
  }

  return (
    <AnimatedSlideUpPanel
      inline
      ref={sheetRef}
      onHide={handleHide}
      height={panelHeight}
      keyboardAware
    >
      {selectInfo.musicInfo ? (
        <AddMusicPanel
          mode="single"
          count={1}
          cover={selectInfo.musicInfo?.meta?.picUrl ?? undefined}
          songTitle={selectInfo.musicInfo?.name}
          artist={selectInfo.musicInfo?.singer}
          tabs={
            <View style={{ flexDirection: 'row', gap: s(10) }}>
              {PLATFORM_OPTIONS.map((option) => {
                const active = option.id === playlistType
                return (
                  <Pressable
                    key={option.id}
                    onPress={() => {
                      handlePlaylistTypeChange(option.id as 'local' | 'wy' | 'tx' | 'kg')
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    style={{
                      flex: 1,
                      height: s(40),
                      borderRadius: s(20),
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: active ? ak.accent : ak.surface3,
                    }}
                  >
                    <Text size={14} color={active ? ak.accentFg : ak.fg} numberOfLines={1}>
                      {option.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          }
          onClose={handleClose}
          atTop={addMusicLocationType === 'top'}
          onToggleAtTop={() => {
            settingAction.updateSetting({
              'list.addMusicLocationType': addMusicLocationType === 'top' ? 'bottom' : 'top',
            })
          }}
          multi={multi}
          onToggleMulti={() => {
            setMulti((prev) => {
              if (prev) setSelectedLists([])
              return !prev
            })
          }}
          selectedCount={selectedLists.length}
          onConfirm={() => {
            confirmLists(selectedLists)
          }}
        >
          {(keyword: string) => (
            <List
              keyword={keyword}
              onContentHeight={setListHeight}
              musicInfo={selectInfo.musicInfo as LX.Music.MusicInfo}
              playlistType={playlistType}
              multi={multi}
              maxHeight={listMaxHeight}
              selectedIds={selectedLists.map((item) => String(item.id))}
              onPress={handleListPress}
            />
          )}
        </AddMusicPanel>
      ) : null}
    </AnimatedSlideUpPanel>
  )
})
