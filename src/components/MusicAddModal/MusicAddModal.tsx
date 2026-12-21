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
import { addSongsToPlaylist as kgBatchAddSongs } from '@/utils/musicSdk/kg/utils/api'
import { useI18n } from '@/lang'
import { addListMusics, removeListMusics } from '@/core/list'
import listState from '@/store/list/state'
import settingState from '@/store/setting/state'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import { Pressable, View } from 'react-native'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action.ts'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { log } from '@/utils/log'
import { applyTxSongMetaFix } from '@/utils/txSongMetaFix'

const PLATFORM_OPTIONS = [
  { id: 'local', label: '本地歌单' },
  { id: 'wy', label: '网易歌单' },
  { id: 'tx', label: 'QQ歌单' },
  { id: 'kg', label: '酷狗歌单' },
] as const

type PlaylistType = (typeof PLATFORM_OPTIONS)[number]['id']

export interface SelectInfo {
  musicInfo?: LX.Music.MusicInfo | null
  selectedList?: LX.Music.MusicInfo[]
  listId: string
  isMove: boolean
}

const initSelectInfo: SelectInfo = { selectedList: [], listId: '', isMove: false }

export interface MusicAddModalProps {
  onAdded?: () => void
}

export interface MusicAddModalType {
  show: (info: SelectInfo) => void
}

export type MusicMultiAddModalProps = MusicAddModalProps
export type MusicMultiAddModalType = MusicAddModalType

export default forwardRef<MusicAddModalType, MusicAddModalProps>(({ onAdded }, ref) => {
  const t = useI18n()
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const [multi, setMulti] = useState(false)
  const [selectedLists, setSelectedLists] = useState<LX.List.MyListInfo[]>([])
  const addMusicLocationType = useSettingValue('list.addMusicLocationType')
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo)
  const musicList = selectInfo.selectedList?.length
    ? selectInfo.selectedList
    : selectInfo.musicInfo
      ? [selectInfo.musicInfo]
      : []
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
      const selectedList = info.selectedList?.length
        ? info.selectedList
        : info.musicInfo
          ? [info.musicInfo]
          : []
      setSelectInfo({ ...info, musicInfo: null, selectedList })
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
    setSelectInfo(initSelectInfo)
  }

  const isLocalList = (id: string) => listState.allList.some((list) => list.id === id)

  const addToTarget = async (
    list: LX.List.MyListInfo,
    songs: LX.Music.MusicInfo[],
    account: PlaylistAccount | null,
    isMove: boolean
  ): Promise<{ toast?: string }> => {
    const id = String(list.id)
    if (!account) {
      if (!isLocalList(id)) throw new Error('目标本地歌单不存在')
      await addListMusics(id, songs, addMusicLocationType)
      return {}
    }

    const source = account.source
    if (!isCurrentPlaylistAccount(account)) throw new Error('登录账号已变更')
    if (source === 'wy') {
      const invalidSongs = songs.filter((music) => {
        const songId = music.meta.songId
        return !songId || !/^\d+$/.test(String(songId))
      })
      if (invalidSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=wy stage=validate count=${invalidSongs.length} reason=invalid_param`
        )
        throw new Error(
          songs.length === 1
            ? '该歌曲不支持添加到网易云歌单（ID格式不兼容）'
            : `${invalidSongs.length}首歌曲不支持添加到网易云歌单（ID格式不兼容）`
        )
      }
      const rawId = String(list.id)
      const toListId = rawId.startsWith('wy__') ? rawId.slice(4) : rawId
      if (!/^\d+$/.test(toListId))
        throw new Error('目标歌单 ID 格式错误，请选择网易云歌单')

      const songIds = songs.map((music) => String(music.meta.songId)).reverse()
      await wyApi.manipulatePlaylistTracks('add', toListId, songIds, account)
      const likes = isOwnFavoriteList(account, `wy__${toListId}`)
      if (
        !commitPlatformTracksWrite(
          account,
          likes,
          () => {
            updateWySubscribedPlaylistTrackCount(toListId, songIds.length)
          },
          { likes: { ids: songIds, liked: true } }
        )
      )
        throw new Error('登录账号已变更')

      publishPlaylistTrackChanges({
        source,
        listId: toListId,
        likes,
        added: songs.filter(
          (song): song is LX.Music.MusicInfo_online_common => song.source === 'wy'
        ),
      })
      return {}
    }

    if (source === 'tx') {
      const nonTxSongs = songs.filter((music) => music.source !== 'tx')
      if (nonTxSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=tx stage=validate count=${nonTxSongs.length} reason=unsupported`
        )
        throw new Error(
          songs.length === 1
            ? 'QQ歌单只能添加QQ音乐的歌曲，不支持跨平台添加'
            : `QQ歌单只能添加QQ音乐的歌曲，有${nonTxSongs.length}首歌曲不支持跨平台添加`
        )
      }
      if (!id.startsWith('tx__') || id.length === 4)
        throw new Error('目标歌单 ID 格式错误，请选择 QQ 歌单')
      const toListId = id.slice(4)
      const songMeta: Record<string, { name: string; singer: string }> = {}
      const songMids = songs
        .map((music) => {
          const track = resolveQQTrack(music)
          const key = track.songId || track.songMid
          if (!key) throw new Error('歌曲 mid 为空，无法添加')
          songMeta[key] = { name: music.name, singer: music.singer }
          return key
        })
        .reverse()
      const result: any = await txApi.addSongToPlaylist(toListId, songMids, songMeta)
      if (!isCurrentPlaylistAccount(account)) throw new Error('登录账号已变更')
      const confirmedIds: string[] = result?.confirmedIds ?? []
      if (!result?.success || !confirmedIds.length) throw new Error(result?.message || '')
      const likes = result.isLikedPlaylist
      const failedCount = Number(result?.failedCount ?? 0)
      const resolvedCount = Number(result?.resolvedCount ?? confirmedIds.length)
      const fixedSongs = result?.fixedSongs ?? []
      if (
        !commitPlatformTracksWrite(account, likes, undefined, {
          likes: { ids: confirmedIds, liked: true },
        })
      )
        throw new Error('登录账号已变更')

      const confirmed = new Set(confirmedIds)
      const added = songs.flatMap((song) => {
        if (song.source !== 'tx') return []
        const track = resolveQQTrack(song)
        const fix = fixedSongs.find(
          (row: { oldMid: string }) => row.oldMid === (track.songId || track.songMid)
        )?.fix
        if (fix && confirmed.has(String(fix.songId)))
          return [
            {
              ...song,
              meta: {
                ...song.meta,
                id: fix.songId,
                songmid: fix.songmid,
                songId: fix.songmid,
                strMediaMid: fix.strMediaMid,
              },
            },
          ]
        return confirmed.has(getQQLikedSongKey(song)) ? [song] : []
      })
      publishPlaylistTrackChanges({ source: 'tx', listId: toListId, likes, added })

      let fixedCount = 0
      if (fixedSongs.length > 0) {
        try {
          fixedCount = applyTxSongMetaFix(fixedSongs, songs)
        } catch (fixErr: any) {
          log.error(
            `LIBRARY song_meta_fix_failed platform=tx count=${fixedSongs.length} reason=${fixErr?.message ?? 'unknown'}`
          )
        }
      }
      return {
        toast:
          failedCount > 0
            ? `已添加 ${resolvedCount} 首，${failedCount} 首未确认添加${fixedCount > 0 ? `，已自动修复 ${fixedCount} 首过期歌曲ID` : ''}`
            : fixedCount > 0
              ? `${t('list_edit_action_tip_add_success')}，已自动修复 ${fixedCount} 首过期歌曲ID`
              : undefined,
      }
    }

    if (source === 'kg') {
      const cookie = account.cookie
      if (!cookie) throw new Error('请先在设置中登录酷狗账号')
      const nonKgSongs = songs.filter((music) => music.source !== 'kg')
      if (nonKgSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=kg stage=validate count=${nonKgSongs.length} reason=unsupported`
        )
        throw new Error(
          songs.length === 1
            ? '酷狗歌单只能添加酷狗音乐的歌曲，不支持跨平台添加'
            : `酷狗歌单只能添加酷狗音乐的歌曲，有${nonKgSongs.length}首歌曲不支持跨平台添加`
        )
      }
      const invalidSongs = songs.filter(
        (music) => !(music.meta as any).hash && !music.meta.songId
      )
      if (invalidSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=kg stage=validate count=${invalidSongs.length} reason=invalid_param`
        )
        throw new Error(`${invalidSongs.length}首歌曲 hash 为空，无法添加`)
      }
      const toListId = id.replace(/^kg__/, '')
      const listid = Number(('listid' in list ? (list as any).listid : undefined) || toListId)
      if (!Number.isSafeInteger(listid) || listid <= 0) throw new Error('歌单ID格式错误')
      const songsInfo = songs.map((music) => ({
        name: music.name,
        hash: (music.meta as any).hash || '',
        album_id: Number((music.meta as any).albumId) || 0,
        mixsongid: Number((music.meta as any).mixSongId || music.meta.songId) || 0,
      }))
      const result = await kgBatchAddSongs(cookie, listid, songsInfo)
      if (!isCurrentPlaylistAccount(account)) throw new Error('登录账号已变更')
      if (!result.success) throw new Error(result.message || '')
      const likes = isOwnFavoriteList(account, `kg__${toListId}`)
      const confirmed = result.addedCount === songsInfo.length
      if (
        !commitPlatformTracksWrite(account, likes, undefined, {
          likes: confirmed
            ? {
                ids: songs.map(
                  (music) => (music.source === 'kg' && (music.meta as any).hash) || music.meta.songId
                ),
                liked: true,
              }
            : undefined,
          likesStateIncomplete: !confirmed && result.addedCount !== 0,
        })
      )
        throw new Error('登录账号已变更')
      const addedCount = result.addedCount
      if (confirmed) {
        publishPlaylistTrackChanges({
          source: 'kg',
          listId: toListId,
          likes,
          added: songs.filter((song) => song.source === 'kg'),
        })
      } else if (addedCount !== 0) {
        publishPlaylistTrackChanges({
          source: 'kg',
          listId: toListId,
          likes,
          unconfirmed: true,
          addedCount: addedCount ?? undefined,
        })
      }
      return {
        toast: confirmed
          ? undefined
          : addedCount !== null && addedCount >= 0 && addedCount < songsInfo.length
            ? `酷狗只返回 ${addedCount}/${songsInfo.length} 条添加结果，未确认具体曲目，请手动刷新歌单查看`
            : '酷狗未返回可确认的添加结果，请手动刷新歌单查看',
      }
    }

    if (isMove && !isCurrentPlaylistAccount(account)) throw new Error('登录账号已变更')
    return {}
  }

  const confirmLists = async (lists: LX.List.MyListInfo[], account: PlaylistAccount | null) => {
    const { listId: fromListId, isMove } = selectInfo
    const songs = musicList
    if (submitting.current || !songs.length || !lists.length || platform.current !== playlistType)
      return
    if (playlistType === 'local' ? account !== null : account?.source !== playlistType) return
    if (account && !isCurrentPlaylistAccount(account)) {
      clearTargets()
      return
    }
    if (
      isMove &&
      playlistType !== 'local' &&
      songs.some((music) => music.source !== playlistType)
    ) {
      toast(t(`${playlistType}_source_only`))
      return
    }
    if (
      isMove &&
      (!isLocalList(fromListId) ||
        lists.some(({ id }) => String(id) === String(fromListId)))
    ) {
      toast('请选择与原歌单不同的目标')
      return
    }

    submitting.current = true
    sheetRef.current?.setVisible(false)
    try {
      const results = await Promise.allSettled(
        lists.map((list) => addToTarget(list, songs, account, isMove))
      )
      if (account && !isCurrentPlaylistAccount(account)) return

      let confirmed = 0
      let failureMessage = ''
      let successMessage = ''
      for (const [i, result] of results.entries()) {
        if (result.status === 'fulfilled' && (account || isLocalList(String(lists[i].id)))) {
          confirmed++
          if (result.value?.toast) successMessage ||= result.value.toast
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
          await removeListMusics(
            fromListId,
            songs.map(({ id }) => id)
          )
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
        toast(
          successMessage ||
            t(isMove ? 'list_edit_action_tip_move_success' : 'list_edit_action_tip_add_success')
        )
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
      {musicList.length > 0 ? (
        <AddMusicPanel
          mode={musicList.length > 1 ? 'multi' : 'single'}
          count={musicList.length}
          cover={musicList[0]?.meta?.picUrl ?? undefined}
          songTitle={musicList[0]?.name}
          artist={musicList[0]?.singer}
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
