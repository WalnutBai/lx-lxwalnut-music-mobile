import { commitPlatformTracksWrite, isOwnFavoriteList } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { toast } from '@/utils/tools'
import Title from './Title'
import List from './List'
import Button from '@/components/common/Button'
import wyApi from '@/utils/musicSdk/wy/user'
import txApi from '@/utils/musicSdk/tx/user'
import { getQQLikedSongKey, resolveQQTrack } from '@/utils/musicSdk/tx/qqTrackIdentity'
import {
  addSongToPlaylist as addKgSongToPlaylist,
  removeSongsFromPlaylist as removeKgSongsFromPlaylist,
} from '@/utils/musicSdk/kg/utils/api'
import { useI18n } from '@/lang'
import { addListMusics, moveListMusics } from '@/core/list'
import settingState from '@/store/setting/state'
import { useTheme } from '@/store/theme/hook'
import { getPlaylistType, savePlaylistType } from '@/utils/data'
import { Text, View } from 'react-native'
import { updateWySubscribedPlaylistTrackCount } from '@/store/user/action.ts'
import { publishPlaylistTrackChanges } from '@/core/playlistTrackChanges'
import { useWyUid } from '@/store/user/hook.ts'
import { log } from '@/utils/log'
import { useSettingValue } from '@/store/setting/hook'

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
  const dialogRef = useRef<DialogType>(null)
  const [selectInfo, setSelectInfo] = useState<SelectInfo>(initSelectInfo as SelectInfo)
  const [playlistType, setPlaylistType] = useState<'local' | 'wy' | 'tx' | 'kg'>('local')
  const theme = useTheme()
  const wyUid = useWyUid()
  const kgCookie = useSettingValue('common.kg_cookie')

  useEffect(() => {
    getPlaylistType().then(setPlaylistType)
  }, [])

  const handlePlaylistTypeChange = (type: 'local' | 'wy' | 'tx' | 'kg') => {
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
      setSelectInfo({ ...selectInfo, musicInfo: null })
    })
  }

  const handleSelect = (listInfo: LX.List.MyListInfo) => {
    const { musicInfo, listId: fromListId, isMove } = selectInfo
    dialogRef.current?.setVisible(false)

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

      if (isMove) {
        wyApi
          .manipulatePlaylistTracks('add', toListId, [songId], account)
          .then(() => {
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
            const sourcePlaylistId = fromListId.replace('wy__', '')

            publishPlaylistTrackChanges({
              source: 'wy',
              listId: toListId,
              likes,
              added: musicInfo.source === 'wy' ? [musicInfo] : [],
            })
            return wyApi.manipulatePlaylistTracks('del', sourcePlaylistId, [songId], account)
          })
          .then(() => {
            const sourcePlaylistId = fromListId.replace('wy__', '')
            const likes = isOwnFavoriteList(account, `wy__${sourcePlaylistId}`)
            if (
              !commitPlatformTracksWrite(
                account,
                likes,
                () => {
                  updateWySubscribedPlaylistTrackCount(sourcePlaylistId, -1)
                },
                { likes: { ids: [songId], liked: false } }
              )
            )
              return
            onAdded?.()
            toast(t('list_edit_action_tip_move_success'))

            publishPlaylistTrackChanges({
              source: 'wy',
              listId: sourcePlaylistId,
              likes,
              removed: musicInfo.source === 'wy' ? [musicInfo] : [],
            })
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
            log.error(
              `LIBRARY song_move_failed platform=wy listId=${toListId} songId=${songId} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_move_failed'))
          })
      } else {
        wyApi
          .manipulatePlaylistTracks('add', toListId, [songId], account)
          .then(() => {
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
            onAdded?.()
            toast(t('list_edit_action_tip_add_success'))

            publishPlaylistTrackChanges({
              source: 'wy',
              listId: toListId,
              likes,
              added: musicInfo.source === 'wy' ? [musicInfo] : [],
            })
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
            log.error(
              `LIBRARY song_add_failed platform=wy listId=${toListId} songId=${songId} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_add_failed'))
          })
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

      if (isMove) {
        const sourcePlaylistId = fromListId.replace('tx__', '')
        txApi
          .addSongToPlaylist(toListId, [String(songMid)])
          .then((result) => {
            if (
              !commitPlatformTracksWrite(account, result.isLikedPlaylist, undefined, {
                likes: { ids: result.confirmedIds, liked: true },
              })
            )
              return

            if (result.confirmedIds.includes(getQQLikedSongKey(musicInfo)))
              publishPlaylistTrackChanges({
                source: 'tx',
                listId: toListId,
                likes: result.isLikedPlaylist,
                added: [musicInfo],
              })
            return txApi.removeSongFromPlaylist(sourcePlaylistId, [String(songMid)])
          })
          .then((result) => {
            if (!result) return
            const likes = result.isLikedPlaylist
            if (
              !commitPlatformTracksWrite(account, likes, undefined, {
                likes: { ids: result.confirmedIds, liked: false },
              })
            )
              return
            onAdded?.()
            toast(t('list_edit_action_tip_move_success'))

            if (result.confirmedIds.includes(getQQLikedSongKey(musicInfo)))
              publishPlaylistTrackChanges({
                source: 'tx',
                listId: sourcePlaylistId,
                likes,
                removed: [musicInfo],
              })
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
            log.error(
              `LIBRARY song_move_failed platform=tx listId=${toListId} songId=${songMid} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_move_failed'))
          })
      } else {
        txApi
          .addSongToPlaylist(toListId, [String(songMid)])
          .then((result) => {
            if (
              !commitPlatformTracksWrite(account, result.isLikedPlaylist, undefined, {
                likes: { ids: result.confirmedIds, liked: true },
              })
            )
              return

            onAdded?.()
            toast(t('list_edit_action_tip_add_success'))
            if (result.confirmedIds.includes(getQQLikedSongKey(musicInfo)))
              publishPlaylistTrackChanges({
                source: 'tx',
                listId: toListId,
                likes: result.isLikedPlaylist,
                added: [musicInfo],
              })
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
            log.error(
              `LIBRARY song_add_failed platform=tx listId=${toListId} songId=${songMid} reason=${err?.message ?? 'unknown'}`
            )
            toast(err.message || t('list_edit_action_tip_add_failed'))
          })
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

      if (!kgCookie) {
        toast('请先登录酷狗音乐')
        return
      }

      const songName = musicInfo.name || ''
      const songHash = (musicInfo.meta as any)?.hash || ''
      const albumId = (musicInfo.meta as any)?.albumId || 0
      const mixsongid =
        Number((musicInfo.meta as any)?.mixSongId) || Number(musicInfo.meta?.songId) || 0

      const likeKey = songHash || String(musicInfo.meta.songId)
      const isLikes = (id: string | number) => isOwnFavoriteList(account, `kg__${id}`)
      if (isMove) {
        const sourcePlaylistId = fromListId.replace('kg__', '')
        addKgSongToPlaylist(kgCookie, toListId, {
          name: songName,
          hash: songHash,
          album_id: albumId,
          mixsongid,
        })
          .then((result) => {
            if (!isCurrentPlaylistAccount(account)) return
            if (result.success) {
              const likes = isLikes(toListId)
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
              return removeKgSongsFromPlaylist(kgCookie, Number(sourcePlaylistId), [songHash])
            } else {
              throw new Error(result.message || t('list_edit_action_tip_move_failed'))
            }
          })
          .then((result) => {
            if (!isCurrentPlaylistAccount(account)) return
            if (result?.success) {
              const likes = isLikes(sourcePlaylistId)
              if (
                !commitPlatformTracksWrite(account, likes, undefined, {
                  likes: { ids: [likeKey], liked: false },
                })
              )
                return
              onAdded?.()
              toast(t('list_edit_action_tip_move_success'))

              publishPlaylistTrackChanges({
                source: 'kg',
                listId: sourcePlaylistId,
                likes,
                removed: musicInfo.source === 'kg' ? [musicInfo] : [],
              })
            } else {
              toast(result?.message || t('list_edit_action_tip_move_failed'))
            }
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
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
            if (!isCurrentPlaylistAccount(account)) return
            if (result.success) {
              const likes = isLikes(toListId)
              if (
                !commitPlatformTracksWrite(account, likes, undefined, {
                  likes: { ids: [likeKey], liked: true },
                })
              )
                return
              onAdded?.()
              toast(t('list_edit_action_tip_add_success'))
              const globalCollectionId = String(listInfo.id).replace('kg__', '')

              publishPlaylistTrackChanges({
                source: 'kg',
                listId: globalCollectionId,
                added: musicInfo.source === 'kg' ? [musicInfo] : [],
              })
            } else {
              log.error(
                `LIBRARY song_add_failed platform=kg listId=${toListId} reason=${result.message || 'unknown'}`
              )
              toast(result.message || t('list_edit_action_tip_add_failed'))
            }
          })
          .catch((err) => {
            if (!isCurrentPlaylistAccount(account)) return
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

  return (
    <Dialog ref={dialogRef} onHide={handleHide}>
      {selectInfo.musicInfo ? (
        <>
          <Title musicInfo={selectInfo.musicInfo} isMove={selectInfo.isMove} />
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'center',
              paddingVertical: 10,
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <Button
              onPress={() => handlePlaylistTypeChange('local')}
              style={{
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
          <List
            musicInfo={selectInfo.musicInfo}
            onPress={handleSelect}
            playlistType={playlistType}
          />
        </>
      ) : null}
    </Dialog>
  )
})
