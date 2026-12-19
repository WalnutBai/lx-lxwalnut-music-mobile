import { commitPlatformTracksWrite, isOwnFavoriteList } from '@/core/platformPlaylists'
import {
  capturePlaylistAccount,
  isCurrentPlaylistAccount,
  type PlaylistAccount,
} from '@/core/platformPlaylistSession'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { useKeyboard, useWindowSize } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import List from './List'
import AddMusicPanel from './AddMusicPanelV2'
import Text from '@/components/common/Text'
import settingAction from '@/store/setting/action'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { getQQLikedSongKey, resolveQQTrack } from '@/utils/musicSdk/tx/qqTrackIdentity'
import { addSongToPlaylist as addKgSongToPlaylist } from '@/utils/musicSdk/kg/utils/api'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics, removeListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import { Pressable, View } from 'react-native'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action.ts'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { log } from '@/utils/log'

const PLATFORM_OPTIONS = [
  { id: 'local', label: '本地歌单' },
  { id: 'wy', label: '网易歌单' },
  { id: 'tx', label: 'QQ歌单' },
  { id: 'kg', label: '酷狗歌单' },
] as const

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
      setMulti(false)
      setSelectedLists([])
      requestAnimationFrame(() => {
        sheetRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    requestAnimationFrame(() => {
      setMulti(false)
      setSelectedLists([])
      setSelectInfo({ ...selectInfo, musicInfo: null })
    })
  }

  const confirmLists = (lists: LX.List.MyListInfo[]) => {
    if (!lists.length) return
    sheetRef.current?.setVisible(false)
    const targets = selectInfo.isMove ? lists.slice(0, 1) : lists
    return Promise.all(targets.map(handleSelect))
  }

  const handleListPress = (info: LX.List.MyListInfo) => {
    if (!multi) return confirmLists([info])
    setSelectedLists((prev) =>
      prev.some((p) => String(p.id) === String(info.id))
        ? prev.filter((p) => String(p.id) !== String(info.id))
        : [...prev, info]
    )
  }

  const handleSelect = async (listInfo: LX.List.MyListInfo) => {
    const { musicInfo, listId: fromListId, isMove } = selectInfo

    // Foreign song IDs can match unrelated tracks; never remove the local original after that write.
    if (isMove && playlistType !== 'local' && musicInfo && musicInfo.source !== playlistType) {
      toast(t(`${playlistType}_source_only`))
      return
    }

    const action = isMove ? 'move' : 'add'
    const failed = t(
      isMove ? 'list_edit_action_tip_move_failed' : 'list_edit_action_tip_add_failed'
    )

    const finishOnlineWrite = async (account: PlaylistAccount, musicId: string) => {
      if (!isCurrentPlaylistAccount(account)) return
      if (isMove) {
        try {
          // Only the local Mylist menu opens this modal in move mode.
          await removeListMusics(fromListId, [musicId])
        } catch (error) {
          if (isCurrentPlaylistAccount(account)) {
            const message = error instanceof Error ? error.message : String(error)
            toast(
              t('list_edit_action_tip_add_success') + '，' + t('remove_failed_colon', { message })
            )
          }
          return
        }
        if (!isCurrentPlaylistAccount(account)) return
      }
      onAdded?.()
      toast(t(isMove ? 'list_edit_action_tip_move_success' : 'list_edit_action_tip_add_success'))
    }

    if (playlistType === 'wy') {
      const account = capturePlaylistAccount('wy')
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

      try {
        await wyApi.manipulatePlaylistTracks('add', toListId, [songId], account)
        const likes = isOwnFavoriteList(account, `wy__${toListId}`)
        if (
          !commitPlatformTracksWrite(
            account,
            likes,
            () => {
              updateWySubscribedPlaylistTrackCount(toListId, 1)
            },
            { likes: { ids: [songId], liked: true } }
          )
        )
          return

        publishPlaylistTrackChanges({
          source: 'wy',
          listId: toListId,
          likes,
          added: musicInfo.source === 'wy' ? [musicInfo] : [],
        })
        await finishOnlineWrite(account, musicInfo.id)
      } catch (err: any) {
        if (!isCurrentPlaylistAccount(account)) return
        log.error(
          `LIBRARY song_${action}_failed platform=wy listId=${toListId} songId=${songId} reason=${err?.message ?? 'unknown'}`
        )
        toast(err?.message || failed)
      }
      return
    }

    if (playlistType === 'tx') {
      const account = capturePlaylistAccount('tx')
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

      const track = resolveQQTrack(musicInfo)
      const songMid = track.songId || track.songMid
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

      try {
        const result = await txApi.addSongToPlaylist(toListId, [String(songMid)])
        if (!result.success || !result.confirmedIds?.length)
          throw new Error(result.message || failed)
        const likes = result.isLikedPlaylist
        if (
          !commitPlatformTracksWrite(account, likes, undefined, {
            likes: { ids: result.confirmedIds, liked: true },
          })
        )
          return

        if (result.confirmedIds.includes(getQQLikedSongKey(musicInfo)))
          publishPlaylistTrackChanges({ source: 'tx', listId: toListId, likes, added: [musicInfo] })
        await finishOnlineWrite(account, musicInfo.id)
      } catch (err: any) {
        if (!isCurrentPlaylistAccount(account)) return
        log.error(
          `LIBRARY song_${action}_failed platform=tx listId=${toListId} songId=${songMid} reason=${err?.message ?? 'unknown'}`
        )
        toast(err?.message || failed)
      }
      return
    }

    if (playlistType === 'kg') {
      const account = capturePlaylistAccount('kg')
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

      if (!account.cookie) {
        toast('请先登录酷狗音乐')
        return
      }

      const songName = musicInfo.name || ''
      const songHash = (musicInfo.meta as any)?.hash || ''
      const albumId = (musicInfo.meta as any)?.albumId || 0
      const mixsongid =
        Number((musicInfo.meta as any)?.mixSongId) || Number(musicInfo.meta?.songId) || 0

      const likeKey = songHash || String(musicInfo.meta.songId)
      try {
        const result = await addKgSongToPlaylist(account.cookie, toListId, {
          name: songName,
          hash: songHash,
          album_id: albumId,
          mixsongid,
        })
        if (!result.success) throw new Error(result.message || failed)
        if (isMove && !result.song)
          throw new Error('酷狗未返回可确认的添加结果，已保留原歌曲，请手动刷新目标歌单查看')
        const likes = isOwnFavoriteList(account, `kg__${toListId}`)
        if (
          !commitPlatformTracksWrite(account, likes, undefined, {
            likes: { ids: [likeKey], liked: true },
          })
        )
          return

        publishPlaylistTrackChanges({
          source: 'kg',
          listId: String(toListId),
          likes,
          added: musicInfo.source === 'kg' ? [musicInfo] : [],
        })
        await finishOnlineWrite(account, musicInfo.id)
      } catch (err: any) {
        if (!isCurrentPlaylistAccount(account)) return
        log.error(
          `LIBRARY song_${action}_failed platform=kg listId=${toListId} songId=${songHash} reason=${err?.message ?? 'unknown'}`
        )
        toast(err?.message || failed)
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
          onToggleMulti={
            selectInfo.isMove
              ? undefined
              : () => {
                  setMulti((prev) => {
                    if (prev) setSelectedLists([])
                    return !prev
                  })
                }
          }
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
