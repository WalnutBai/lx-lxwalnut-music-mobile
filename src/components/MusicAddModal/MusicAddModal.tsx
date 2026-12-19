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
import { addListMusics, removeListMusics } from '@/core/list'
import listState from '@/store/list/state'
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

type PlaylistType = (typeof PLATFORM_OPTIONS)[number]['id']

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
  const [playlistType, setPlaylistType] = useState<PlaylistType>('local')
  const platform = useRef<PlaylistType>('local')
  const targets = useRef<LX.List.MyListInfo[]>([])
  const selectedAccount = useRef<PlaylistAccount | null>(null)
  const submitting = useRef(false)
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

  const clearTargets = () => {
    targets.current = []
    selectedAccount.current = null
    setSelectedLists([])
  }

  const setPlatform = (type: PlaylistType) => {
    if (type === platform.current) return
    platform.current = type
    clearTargets()
    setPlaylistType(type)
  }

  useEffect(() => {
    let active = true
    void getPlaylistType().then((type) => {
      const saved = PLATFORM_OPTIONS.find((option) => option.id === type)
      if (active && saved && platform.current === 'local') setPlatform(saved.id)
    })
    const handleConfigUpdate = () => {
      const account = selectedAccount.current
      if (account && !isCurrentPlaylistAccount(account)) clearTargets()
    }
    global.state_event.on('configUpdated', handleConfigUpdate)
    return () => {
      active = false
      global.state_event.off('configUpdated', handleConfigUpdate)
    }
  }, [])

  const handlePlaylistTypeChange = (type: PlaylistType) => {
    setPlatform(type)
    void savePlaylistType(type)
  }

  useImperativeHandle(ref, () => ({
    show(info) {
      setSelectInfo(info)
      setMulti(false)
      clearTargets()
      requestAnimationFrame(() => {
        sheetRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    clearTargets()
    setMulti(false)
    setSelectInfo({ ...selectInfo, musicInfo: null })
  }

  const isLocalList = (id: string) => listState.allList.some((list) => list.id === id)

  const addToTarget = async (
    list: LX.List.MyListInfo,
    music: LX.Music.MusicInfo,
    account: PlaylistAccount | null,
    isMove: boolean
  ) => {
    const id = String(list.id)
    if (!account) {
      if (!isLocalList(id)) throw new Error('目标本地歌单不存在')
      await addListMusics(id, [music], addMusicLocationType)
      return
    }

    const source = account.source
    if (!isCurrentPlaylistAccount(account)) throw new Error('登录账号已变更')
    if (source === 'wy') {
      const songId = String(music.meta.songId)
      if (!/^\d+$/.test(songId)) throw new Error('该歌曲不支持添加到网易云歌单（ID格式不兼容）')
      if (!/^\d+$/.test(id)) throw new Error('目标歌单 ID 格式错误，请选择网易云歌单')

      await wyApi.manipulatePlaylistTracks('add', id, [songId], account)
      const likes = isOwnFavoriteList(account, `wy__${id}`)
      if (
        !commitPlatformTracksWrite(
          account,
          likes,
          () => {
            updateWySubscribedPlaylistTrackCount(id, 1)
          },
          { likes: { ids: [songId], liked: true } }
        )
      )
        throw new Error('登录账号已变更')

      publishPlaylistTrackChanges({
        source,
        listId: id,
        likes,
        added: music.source === 'wy' ? [music] : [],
      })
      return
    }

    if (source === 'tx') {
      if (music.source !== 'tx') throw new Error('QQ歌单只能添加QQ音乐的歌曲，不支持跨平台添加')
      const track = resolveQQTrack(music)
      const songMid = track.songId || track.songMid
      if (!songMid) throw new Error('歌曲 mid 为空，无法添加')
      if (!id.startsWith('tx__') || id.length === 4)
        throw new Error('目标歌单 ID 格式错误，请选择 QQ 歌单')
      const listId = id.slice(4)
      const result = await txApi.addSongToPlaylist(listId, [String(songMid)])
      if (!result.success || !result.confirmedIds?.length) throw new Error(result.message || '')
      const likes = result.isLikedPlaylist
      if (
        !commitPlatformTracksWrite(account, likes, undefined, {
          likes: { ids: result.confirmedIds, liked: true },
        })
      )
        throw new Error('登录账号已变更')
      if (result.confirmedIds.includes(getQQLikedSongKey(music)))
        publishPlaylistTrackChanges({ source, listId, likes, added: [music] })
      return
    }

    const listId = Number(('listid' in list ? list.listid : undefined) || id.replace(/^kg__/, ''))
    if (!Number.isSafeInteger(listId) || listId <= 0) throw new Error('歌单ID格式错误')
    if (!account.cookie) throw new Error('请先登录酷狗音乐')

    const kgMeta = music.meta as { hash?: string; albumId?: number; mixSongId?: number }
    const songHash = kgMeta.hash || ''
    const result = await addKgSongToPlaylist(account.cookie, listId, {
      name: music.name,
      hash: songHash,
      album_id: Number(kgMeta.albumId) || 0,
      mixsongid: Number(kgMeta.mixSongId) || Number(music.meta.songId) || 0,
    })
    if (!result.success) throw new Error(result.message || '')
    if (isMove && !result.song)
      throw new Error('酷狗未返回可确认的添加结果，已保留原歌曲，请手动刷新目标歌单查看')
    const likes = isOwnFavoriteList(account, `kg__${listId}`)
    if (
      !commitPlatformTracksWrite(account, likes, undefined, {
        likes: { ids: [songHash || String(music.meta.songId)], liked: true },
      })
    )
      throw new Error('登录账号已变更')
    publishPlaylistTrackChanges({
      source,
      listId: String(listId),
      likes,
      added: music.source === 'kg' ? [music] : [],
    })
  }

  const confirmLists = async (lists: LX.List.MyListInfo[], account: PlaylistAccount | null) => {
    const { musicInfo, listId: fromListId, isMove } = selectInfo
    if (submitting.current || !musicInfo || !lists.length || platform.current !== playlistType)
      return
    if (playlistType === 'local' ? account !== null : account?.source !== playlistType) return
    if (account && !isCurrentPlaylistAccount(account)) {
      clearTargets()
      return
    }
    if (isMove && playlistType !== 'local' && musicInfo.source !== playlistType) {
      toast(t(`${playlistType}_source_only`))
      return
    }
    if (isMove && (!isLocalList(fromListId) || lists.some(({ id }) => id === fromListId))) {
      toast('请选择与原歌单不同的目标')
      return
    }

    submitting.current = true
    sheetRef.current?.setVisible(false)
    try {
      const results = await Promise.allSettled(
        lists.map((list) => addToTarget(list, musicInfo, account, isMove))
      )
      if (account && !isCurrentPlaylistAccount(account)) return

      let confirmed = 0
      let failureMessage = ''
      for (const [i, result] of results.entries()) {
        if (result.status === 'fulfilled' && (account || isLocalList(lists[i].id))) {
          confirmed++
        } else if (result.status === 'rejected') {
          const message =
            result.reason instanceof Error ? result.reason.message : String(result.reason)
          failureMessage ||= message
          log.error(
            `LIBRARY song_add_failed platform=${playlistType} listId=${lists[i].id} reason=${message}`
          )
        }
      }

      if (confirmed === lists.length && isMove) {
        try {
          await removeListMusics(fromListId, [musicInfo.id])
        } catch (error) {
          if (account && !isCurrentPlaylistAccount(account)) return
          const message = error instanceof Error ? error.message : String(error)
          onAdded?.()
          toast(
            t('list_edit_action_tip_add_success') + '，' + t('remove_failed_colon', { message })
          )
          return
        }
      }
      if (account && !isCurrentPlaylistAccount(account)) return
      if (confirmed) onAdded?.()
      if (confirmed === lists.length) {
        toast(t(isMove ? 'list_edit_action_tip_move_success' : 'list_edit_action_tip_add_success'))
      } else if (confirmed) {
        toast(`已添加到 ${confirmed}/${lists.length} 个歌单${isMove ? '，原曲保留' : ''}`)
      } else {
        toast(
          failureMessage ||
            t(isMove ? 'list_edit_action_tip_move_failed' : 'list_edit_action_tip_add_failed')
        )
      }
    } finally {
      submitting.current = false
    }
  }

  const handleListPress = (info: LX.List.MyListInfo) => {
    if (platform.current !== playlistType) return
    const account = playlistType === 'local' ? null : capturePlaylistAccount(playlistType)
    if (!multi) return confirmLists([info], account)
    if (selectedAccount.current && !isCurrentPlaylistAccount(selectedAccount.current))
      clearTargets()
    selectedAccount.current = account
    const next = targets.current.some((list) => String(list.id) === String(info.id))
      ? targets.current.filter((list) => String(list.id) !== String(info.id))
      : [...targets.current, info]
    targets.current = next
    setSelectedLists(next)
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
            if (multi) clearTargets()
            setMulti(!multi)
          }}
          selectedCount={selectedLists.length}
          onConfirm={() => confirmLists(targets.current, selectedAccount.current)}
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
