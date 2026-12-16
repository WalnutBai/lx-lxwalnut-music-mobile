import { commitPlatformTracksWrite, isOwnFavoriteList } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { toast } from '@/utils/tools'
import Title from './Title'
import List from './List'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { useTheme } from '@/store/theme/hook'
import Button from '@/components/common/Button'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { getQQLikedSongKey, resolveQQTrack } from '@/utils/musicSdk/tx/qqTrackIdentity'

import { addSongsToPlaylist as kgBatchAddSongs } from '@/utils/musicSdk/kg/utils/api'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { Text, View } from 'react-native'
import { useWyUid } from '@/store/user/hook.ts'
import { log } from '@/utils/log'
import { applyTxSongMetaFix } from '@/utils/txSongMetaFix'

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
  const dialogRef = useRef<DialogType>(null)
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo)
  const [playlistType, setPlaylistType] = useState<'local' | 'wy' | 'tx' | 'kg'>('local')
  const theme = useTheme()
  const wyUid = useWyUid()

  useEffect(() => {
    getPlaylistType().then(setPlaylistType)
  }, [])

  const handlePlaylistTypeChange = (type: 'local' | 'wy' | 'tx') => {
    setPlaylistType(type)
    void savePlaylistType(type)
  }

  useImperativeHandle(ref, () => ({
    show(selectInfo) {
      setSelectInfo(selectInfo)

      requestAnimationFrame(() => {
        dialogRef.current?.setVisible(true)
      })
    },
  }))

  const handleHide = () => {
    requestAnimationFrame(() => {
      setSelectInfo({ ...selectInfo, selectedList: [] })
    })
  }

  const handleSelect = (listInfo: LX.List.MyListInfo) => {
    const { selectedList, listId: fromListId } = selectInfo
    dialogRef.current?.setVisible(false)

    if (playlistType === 'wy') {
      const account = capturePlaylistAccount('wy')
      if (!selectedList.length) {
        log.error('LIBRARY song_add_failed platform=wy stage=validate reason=invalid_param')
        return
      }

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

    if (playlistType === 'tx') {
      const account = capturePlaylistAccount('tx')
      if (!selectedList.length) {
        log.error('LIBRARY song_add_failed platform=tx stage=validate reason=invalid_param')
        return
      }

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
    if (playlistType === 'kg') {
      const account = capturePlaylistAccount('kg')
      if (!selectedList.length) {
        log.error('LIBRARY song_add_failed platform=kg stage=validate reason=invalid_param')
        return
      }

      const cookie = settingState.setting['common.kg_cookie'] || ''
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

      const invalidSongs = selectedList.filter((m) => !m.meta.hash && !m.meta.songId)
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
        hash: music.meta.hash || '',
        album_id: Number(music.meta.albumId) || 0,
        mixsongid: Number(music.meta.mixSongId || music.meta.songId) || 0,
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
                ? { ids: selectedList.map((m) => m.meta.hash || m.meta.songId), liked: true }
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
    const doMove = selectInfo.isMove && !!fromListId && fromListId !== toListId
    const action = doMove
      ? moveListMusics(fromListId, toListId, musics, addMusicLocationType)
      : addListMusics(toListId, musics, addMusicLocationType)
    void action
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

  return (
    <Dialog ref={dialogRef} onHide={handleHide}>
      {selectInfo.selectedList.length ? (
        <>
          <Title selectedList={selectInfo.selectedList} />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              paddingVertical: 10,
              flexWrap: 'wrap',
            }}
          >
            <Button
              onPress={() => handlePlaylistTypeChange('local')}
              style={{
                marginRight: 10,
                marginBottom: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 4,
                backgroundColor:
                  playlistType === 'local'
                    ? theme['c-button-background-active']
                    : theme['c-button-background'],
              }}
            >
              <Text color={theme['c-button-font']}>本地歌单</Text>
            </Button>
            <Button
              onPress={() => handlePlaylistTypeChange('wy')}
              style={{
                marginRight: 10,
                marginBottom: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 4,
                backgroundColor:
                  playlistType === 'wy'
                    ? theme['c-button-background-active']
                    : theme['c-button-background'],
              }}
            >
              <Text color={theme['c-button-font']}>网易歌单</Text>
            </Button>
            <Button
              onPress={() => handlePlaylistTypeChange('tx')}
              style={{
                marginRight: 10,
                marginBottom: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 4,
                backgroundColor:
                  playlistType === 'tx'
                    ? theme['c-button-background-active']
                    : theme['c-button-background'],
              }}
            >
              <Text color={theme['c-button-font']}>QQ歌单</Text>
            </Button>
            <Button
              onPress={() => handlePlaylistTypeChange('kg')}
              style={{
                marginBottom: 5,
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 4,
                backgroundColor:
                  playlistType === 'kg'
                    ? theme['c-button-background-active']
                    : theme['c-button-background'],
              }}
            >
              <Text color={theme['c-button-font']}>酷狗歌单</Text>
            </Button>
          </View>
          <List listId={selectInfo.listId} onPress={handleSelect} playlistType={playlistType} />
        </>
      ) : null}
    </Dialog>
  )
})
