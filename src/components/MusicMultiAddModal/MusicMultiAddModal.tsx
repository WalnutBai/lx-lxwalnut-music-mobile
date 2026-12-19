import { commitPlatformTracksWrite, isOwnFavoriteList } from '@/core/platformPlaylists'
import {
  capturePlaylistAccount,
  isCurrentPlaylistAccount,
  type PlaylistAccount,
} from '@/core/platformPlaylistSession'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import { toast } from '@/utils/tools'
import List from './List'
import AddMusicPanel from '../MusicAddModal/AddMusicPanel'
import AkSeg from '@/screens/Home/Views/Setting/prts/AkSeg'
import Text from '@/components/common/Text'
import settingAction from '@/store/setting/action'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useI18n } from '@/lang'
import { addListMusics, removeListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import listState from '@/store/list/state'
import { useSettingValue } from '@/store/setting/hook'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { getQQLikedSongKey, resolveQQTrack } from '@/utils/musicSdk/tx/qqTrackIdentity'

import { addSongsToPlaylist as kgBatchAddSongs } from '@/utils/musicSdk/kg/utils/api'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { View } from 'react-native'
import { useWyUid } from '@/store/user/hook.ts'
import { log } from '@/utils/log'
import { applyTxSongMetaFix } from '@/utils/txSongMetaFix'

const PLATFORM_OPTIONS = [
  { id: 'local', label: '本地歌单' },
  { id: 'wy', label: '网易歌单' },
  { id: 'tx', label: 'QQ歌单' },
  { id: 'kg', label: '酷狗歌单' },
]

type PlaylistType = 'local' | PlaylistAccount['source']
type Target = {
  list: LX.List.MyListInfo
  platform: PlaylistType
  account: PlaylistAccount | null
}

const POSITION_OPTIONS = [
  { id: 'top', label: '顶部' },
  { id: 'bottom', label: '底部' },
]

export interface SelectInfo {
  selectedList: LX.Music.MusicInfo[]
  listId: string
  isMove: boolean
}
const initSelectInfo = { selectedList: [], listId: '', isMove: false }

export interface MusicMultiAddModalProps {
  onAdded?: () => void
}
export interface MusicMultiAddModalType {
  show: (info: SelectInfo) => void
}

export default forwardRef<MusicMultiAddModalType, MusicMultiAddModalProps>(({ onAdded }, ref) => {
  const t = useI18n()
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const targetRef = useRef<Target | null>(null)
  const addMusicLocationType = useSettingValue('list.addMusicLocationType')
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo)
  const selectInfoRef = useRef<SelectInfo>(initSelectInfo)
  const [playlistType, setPlaylistType] = useState<PlaylistType>('local')
  const playlistTypeRef = useRef<PlaylistType>('local')
  const selectedTabRef = useRef(false)
  const [, setAccountRevision] = useState(0)
  const account = playlistType === 'local' ? null : capturePlaylistAccount(playlistType)
  const { ak, s } = useAk()
  const wyUid = useWyUid()

  const clearTarget = useCallback(() => {
    targetRef.current = null
    setTarget(null)
  }, [])

  const switchPlaylistType = useCallback(
    (type: PlaylistType) => {
      if (type === playlistTypeRef.current) return
      playlistTypeRef.current = type
      clearTarget()
      setPlaylistType(type)
    },
    [clearTarget]
  )

  useEffect(() => {
    let active = true
    void getPlaylistType().then((type) => {
      if (!active || selectedTabRef.current || !PLATFORM_OPTIONS.some(({ id }) => id === type))
        return
      switchPlaylistType(type as PlaylistType)
    })
    const handleAccountChange = (keys: Array<keyof LX.AppSetting>) => {
      const platform = playlistTypeRef.current
      if (platform === 'local') return
      if (
        !keys.includes(`common.${platform}_cookie`) &&
        !(platform === 'tx' && keys.includes('common.tx_cookie_source'))
      )
        return
      const selectedAccount = targetRef.current?.account
      if (selectedAccount && !isCurrentPlaylistAccount(selectedAccount)) clearTarget()
      setAccountRevision((revision) => revision + 1)
    }
    global.state_event.on('configUpdated', handleAccountChange)
    return () => {
      active = false
      global.state_event.off('configUpdated', handleAccountChange)
    }
  }, [clearTarget, switchPlaylistType])

  const handlePlaylistTypeChange = (type: PlaylistType) => {
    selectedTabRef.current = true
    switchPlaylistType(type)
    void savePlaylistType(type)
  }

  useImperativeHandle(ref, () => ({
    show(info) {
      selectInfoRef.current = info
      setSelectInfo(info)
      clearTarget()
      requestAnimationFrame(() => {
        sheetRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    if (selectInfoRef.current !== selectInfo) return
    selectInfoRef.current = initSelectInfo
    clearTarget()
    setSelectInfo(initSelectInfo)
  }

  const handleSelect = (selected: Target) => {
    if (
      targetRef.current !== selected ||
      playlistTypeRef.current !== selected.platform ||
      selectInfoRef.current !== selectInfo ||
      (selected.account && !isCurrentPlaylistAccount(selected.account))
    )
      return
    const { list: listInfo, account } = selected
    const { selectedList, listId: fromListId, isMove } = selectInfo
    if (!selectedList.length) return

    if (
      selected.platform === 'local' &&
      (!listState.allList.some(({ id }) => id === listInfo.id) ||
        (isMove &&
          (fromListId === listInfo.id || !listState.allList.some(({ id }) => id === fromListId))))
    ) {
      clearTarget()
      toast(t(isMove ? 'list_edit_action_tip_move_failed' : 'list_edit_action_tip_add_failed'))
      return
    }

    clearTarget()
    sheetRef.current?.setVisible(false)

    if (account?.source === 'wy') {
      const invalidSongs = selectedList.filter((m) => {
        const songId = m.meta.songId
        return !songId || !/^\d+$/.test(String(songId))
      })

      if (invalidSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=wy stage=validate count=${invalidSongs.length} reason=invalid_param`
        )
        toast(`${invalidSongs.length}首歌曲不支持添加到网易云歌单（ID格式不兼容）`)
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

      const songIds = selectedList.map((m) => m.meta.songId).reverse()

      wyApi
        .manipulatePlaylistTracks('add', toListId, songIds, account)
        .then(() => {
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
            return
          onAdded?.()
          toast(t('list_edit_action_tip_add_success'))

          publishPlaylistTrackChanges({
            source: 'wy',
            listId: toListId,
            likes,
            added: selectedList.filter(
              (song): song is LX.Music.MusicInfo_online_common => song.source === 'wy'
            ),
          })
        })
        .catch((err) => {
          if (!isCurrentPlaylistAccount(account)) return
          log.error(
            `LIBRARY song_add_failed platform=wy listId=${toListId} count=${songIds.length} reason=${err?.message ?? 'unknown'}`
          )
          toast(err.message || t('list_edit_action_tip_add_failed'))
        })
      return
    }

    if (account?.source === 'tx') {
      const nonTxSongs = selectedList.filter((m) => m.source !== 'tx')
      if (nonTxSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=tx stage=validate count=${nonTxSongs.length} reason=unsupported`
        )
        toast(`QQ歌单只能添加QQ音乐的歌曲，有${nonTxSongs.length}首歌曲不支持跨平台添加`)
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

      const songMeta: Record<string, { name: string; singer: string }> = {}
      const songMids = selectedList
        .map((m) => {
          const track = resolveQQTrack(m)
          const key = track.songId || track.songMid
          songMeta[key] = { name: m.name, singer: m.singer }
          return key
        })
        .reverse()

      txApi
        .addSongToPlaylist(toListId, songMids, songMeta)
        .then((res: any) => {
          if (!isCurrentPlaylistAccount(account)) return
          const likes = res.isLikedPlaylist
          const failedCount = Number(res?.failedCount ?? 0)
          const resolvedCount = Number(res?.resolvedCount ?? songMids.length)
          const fixedSongs = res?.fixedSongs ?? []
          const confirmedIds: string[] = res.confirmedIds
          if (
            !commitPlatformTracksWrite(account, likes, undefined, {
              likes: { ids: confirmedIds, liked: true },
            })
          )
            return
          const confirmed = new Set(confirmedIds)
          const added = selectedList.flatMap((song) => {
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
              fixedCount = applyTxSongMetaFix(fixedSongs, selectedList)
            } catch (fixErr: any) {
              log.error(
                `LIBRARY song_meta_fix_failed platform=tx count=${fixedSongs.length} reason=${fixErr?.message ?? 'unknown'}`
              )
            }
          }
          toast(
            failedCount > 0
              ? `已添加 ${resolvedCount} 首，${failedCount} 首未确认添加${fixedCount > 0 ? `，已自动修复 ${fixedCount} 首过期歌曲ID` : ''}`
              : fixedCount > 0
                ? `${t('list_edit_action_tip_add_success')}，已自动修复 ${fixedCount} 首过期歌曲ID`
                : t('list_edit_action_tip_add_success')
          )
        })
        .then(() => {
          if (isCurrentPlaylistAccount(account)) onAdded?.()
        })
        .catch((err) => {
          if (!isCurrentPlaylistAccount(account)) return
          log.error(
            `LIBRARY song_add_failed platform=tx listId=${toListId} count=${songMids.length} reason=${err?.message ?? 'unknown'}`
          )
          toast(err.message || t('list_edit_action_tip_add_failed'))
        })
      return
    }
    if (account?.source === 'kg') {
      const cookie = account.cookie
      if (!cookie) {
        toast('请先在设置中登录酷狗账号')
        return
      }

      const nonKgSongs = selectedList.filter((m) => m.source !== 'kg')
      if (nonKgSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=kg stage=validate count=${nonKgSongs.length} reason=unsupported`
        )
        toast(`酷狗歌单只能添加酷狗音乐的歌曲，有${nonKgSongs.length}首歌曲不支持跨平台添加`)
        return
      }

      const invalidSongs = selectedList.filter((m) => !(m.meta as any).hash && !m.meta.songId)
      if (invalidSongs.length > 0) {
        log.error(
          `LIBRARY song_add_failed platform=kg stage=validate count=${invalidSongs.length} reason=invalid_param`
        )
        toast(`${invalidSongs.length}首歌曲 hash 为空，无法添加`)
        return
      }

      const toListId = String(listInfo.id).replace('kg__', '')
      const listid = Number(toListId)

      const songsInfo = selectedList.map((music) => ({
        name: music.name,
        hash: (music.meta as any).hash || '',
        album_id: Number((music.meta as any).albumId) || 0,
        mixsongid: Number((music.meta as any).mixSongId || music.meta.songId) || 0,
      }))

      kgBatchAddSongs(cookie, listid, songsInfo)
        .then((result) => {
          if (!isCurrentPlaylistAccount(account)) return
          if (!result.success) {
            toast(result.message || t('list_edit_action_tip_add_failed'))
            return
          }
          const likes = isOwnFavoriteList(account, `kg__${toListId}`)
          const confirmed = result.addedCount === songsInfo.length
          if (
            !commitPlatformTracksWrite(account, likes, undefined, {
              likes: confirmed
                ? { ids: selectedList.map((m) => (m.source === 'kg' && m.meta.hash) || m.meta.songId), liked: true }
                : undefined,
              likesStateIncomplete: !confirmed && result.addedCount !== 0,
            })
          )
            return
          onAdded?.()
          const addedCount = result.addedCount
          toast(
            confirmed
              ? t('list_edit_action_tip_add_success')
              : addedCount !== null && addedCount >= 0 && addedCount < songsInfo.length
                ? `酷狗只返回 ${addedCount}/${songsInfo.length} 条添加结果，未确认具体曲目，请手动刷新歌单查看`
                : '酷狗未返回可确认的添加结果，请手动刷新歌单查看'
          )
          if (confirmed) {
            publishPlaylistTrackChanges({
              source: 'kg',
              listId: toListId,
              likes,
              added: selectedList.filter((song) => song.source === 'kg'),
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
        })
        .catch((err) => {
          if (!isCurrentPlaylistAccount(account)) return
          log.error(
            `LIBRARY song_batch_add_failed platform=kg listId=${listid} count=${selectedList.length} reason=${err?.message ?? 'unknown'}`
          )
          toast(err.message || t('list_edit_action_tip_add_failed'))
        })
      return
    }
    const toListId = listInfo.id
    const addMusicLocationType = settingState.setting['list.addMusicLocationType']
    const musics = [...selectInfo.selectedList]
    const doMove = isMove && !!fromListId
    void addListMusics(toListId, musics, addMusicLocationType)
      .then(async () => {
        if (!doMove) return
        if (!listState.allList.some(({ id }) => id === toListId)) throw new Error('目标歌单已删除')
        await removeListMusics(fromListId, musics.map(({ id }) => id))
      })
      .then(() => {
        onAdded?.()
        toast(
          doMove ? t('list_edit_action_tip_move_success') : t('list_edit_action_tip_add_success')
        )
      })
      .catch(() => {
        toast(doMove ? t('list_edit_action_tip_move_failed') : t('list_edit_action_tip_add_failed'))
      })
  }

  const handleClose = () => {
    sheetRef.current?.setVisible(false)
  }

  const trackCount = selectInfo.selectedList.length

  return (
    <AnimatedSlideUpPanel ref={sheetRef} onHide={handleHide} keyboardAware>
      {trackCount ? (
        <AddMusicPanel
          mode="multi"
          count={trackCount}
          tabs={
            <AkSeg
              options={PLATFORM_OPTIONS}
              activeId={playlistType}
              onSelect={(id) => {
                handlePlaylistTypeChange(id as PlaylistType)
              }}
              size="lg"
              stretch
            />
          }
          onClose={handleClose}
          onConfirm={() => {
            if (target) handleSelect(target)
          }}
          confirmDisabled={target == null}
        >
          <List
            listId={selectInfo.listId}
            playlistType={playlistType}
            selectedId={target ? String(target.list.id) : undefined}
            onPress={(list) => {
              if (
                playlistTypeRef.current !== playlistType ||
                selectInfoRef.current !== selectInfo ||
                (account && !isCurrentPlaylistAccount(account))
              )
                return
              const selected = { list, platform: playlistType, account }
              targetRef.current = selected
              setTarget(selected)
            }}
          />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(12),
              paddingTop: s(10),
            }}
          >
            <Text size={11} style={{ fontWeight: '700', color: ak.fgMuted }}>
              添加位置
            </Text>
            <View style={{ flexGrow: 1, flexShrink: 1, marginLeft: s(10) }}>
              <AkSeg
                options={POSITION_OPTIONS}
                activeId={addMusicLocationType}
                onSelect={(id) => {
                  settingAction.updateSetting({
                    'list.addMusicLocationType': id as LX.AddMusicLocationType,
                  })
                }}
                size="lg"
                stretch
              />
            </View>
          </View>
        </AddMusicPanel>
      ) : null}
    </AnimatedSlideUpPanel>
  )
})
