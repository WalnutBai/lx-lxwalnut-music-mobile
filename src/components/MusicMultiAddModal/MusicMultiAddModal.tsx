import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react'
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
import kgApi from '@/utils/musicSdk/kg/user'
import {addWyLikedSong, updateWySubscribedPlaylistTrackCount, addTxLikedSong, addKgLikedSong} from '@/store/user/action'
import { clearListDetailCache } from '@/core/songlist'
import {Text, View} from "react-native";
import {useWySubscribedPlaylists, useKgSubscribedPlaylists, useWyUid} from "@/store/user/hook.ts";
import { log } from '@/utils/log'

export interface SelectInfo {
  selectedList: LX.Music.MusicInfo[]
  listId: string
  isMove: boolean
}
const initSelectInfo = { selectedList: [], listId: '', isMove: false }

export interface MusicMultiAddModalProps {
  onAdded?: () => void
  // onRename: (listInfo: LX.List.UserListInfo) => void
  // onImport: (listInfo: LX.List.MyListInfo, index: number) => void
  // onExport: (listInfo: LX.List.MyListInfo, index: number) => void
  // onSync: (listInfo: LX.List.UserListInfo) => void
  // onRemove: (listInfo: LX.List.UserListInfo) => void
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
  const subscribedPlaylists = useWySubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()
  const wyUid = useWyUid()

  useEffect(() => {
    getPlaylistType().then(setPlaylistType);
  }, []);

  const handlePlaylistTypeChange = (type: 'local' | 'wy' | 'tx') => {
    setPlaylistType(type);
    void savePlaylistType(type);
  };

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
    
    log.info('[MusicMultiAddModal] handleSelect 开始', {
      playlistType,
      toListId: listInfo.id,
      toListName: listInfo.name,
      fromListId,
      selectedCount: selectedList.length,
      selectedSongs: selectedList.map(m => ({
        name: m.name,
        source: m.source,
        songId: m.meta?.songId,
      })),
    })
    
    if (playlistType === 'wy') {
      if (!selectedList.length) {
        log.error('[MusicMultiAddModal] 网易歌单添加失败: selectedList 为空')
        return
      }
      
      const invalidSongs = selectedList.filter(m => {
        const songId = m.meta.songId;
        return !songId || !/^\d+$/.test(String(songId));
      });
      
      if (invalidSongs.length > 0) {
        log.error('[MusicMultiAddModal] 网易歌单添加失败: 部分歌曲 ID 格式不正确', {
          invalidCount: invalidSongs.length,
          invalidSongs: invalidSongs.map(m => ({
            name: m.name,
            source: m.source,
            songId: m.meta?.songId,
          })),
          expected: '纯数字ID',
        })
        toast(`${invalidSongs.length}首歌曲不支持添加到网易云歌单（ID格式不兼容）`)
        return;
      }
      
      const toListId = String(listInfo.id)
      if (toListId.startsWith('tx__')) {
        log.error('[MusicMultiAddModal] 网易歌单添加失败: 目标歌单 ID 格式错误', {
          toListId,
          expected: '网易云歌单ID（纯数字）',
        })
        toast('目标歌单 ID 格式错误，请选择网易云歌单')
        return
      }
      
      const songIds = selectedList.map(m => m.meta.songId).reverse()

      const isLikedPlaylist = (name: string) => name.endsWith('喜欢的音乐')

      wyApi.manipulatePlaylistTracks('add', toListId, songIds).then(() => {
        if (isLikedPlaylist(listInfo.name)) {
          for (const songId of songIds) {
            addWyLikedSong(songId);
          }
        }
        onAdded?.()
        toast(t('list_edit_action_tip_add_success'))
        updateWySubscribedPlaylistTrackCount(toListId, songIds.length)
        clearListDetailCache('wy', toListId)
        global.app_event.playlist_updated({ source: 'wy', listId: toListId })
        log.info('[MusicMultiAddModal] 网易歌单添加成功', { toListId, songCount: songIds.length })
      }).catch((err) => {
        log.error('[MusicMultiAddModal] 网易歌单添加失败', {
          error: err.message || err,
          toListId,
          songCount: songIds.length,
        })
        toast(err.message || t('list_edit_action_tip_add_failed'))
      })
      return
    }
    
    if (playlistType === 'tx') {
      if (!selectedList.length) {
        log.error('[MusicMultiAddModal] QQ歌单添加失败: selectedList 为空')
        return
      }
      
      const nonTxSongs = selectedList.filter(m => m.source !== 'tx');
      if (nonTxSongs.length > 0) {
        log.error('[MusicMultiAddModal] QQ歌单添加失败: 部分歌曲来源不是QQ音乐', {
          nonTxCount: nonTxSongs.length,
          nonTxSongs: nonTxSongs.map(m => ({
            name: m.name,
            source: m.source,
          })),
          note: 'QQ歌单只能添加QQ音乐的歌曲',
        })
        toast(`QQ歌单只能添加QQ音乐的歌曲，有${nonTxSongs.length}首歌曲不支持跨平台添加`)
        return;
      }
      
      const invalidSongs = selectedList.filter(m => !(m.meta as any).mid && !(m.meta as any).songmid && !(m.meta as any).strMediaMid && !m.meta.songId);
      if (invalidSongs.length > 0) {
        log.error('[MusicMultiAddModal] QQ歌单添加失败: 部分歌曲 mid 为空', {
          invalidCount: invalidSongs.length,
          invalidSongs: invalidSongs.map(m => ({
            name: m.name,
            source: m.source,
            meta: m.meta,
          })),
        })
        toast(`${invalidSongs.length}首歌曲 mid 为空，无法添加`)
        return;
      }
      
      const toListId = String(listInfo.id).replace('tx__', '')
      if (!toListId || toListId === String(listInfo.id)) {
        log.error('[MusicMultiAddModal] QQ歌单添加失败: 目标歌单 ID 格式错误', {
          originalId: listInfo.id,
          toListId,
          expected: 'tx__开头的ID',
        })
        toast('目标歌单 ID 格式错误，请选择 QQ 歌单')
        return
      }
      
      const songMids = selectedList.map(m => String((m.meta as any).mid || (m.meta as any).songmid || (m.meta as any).strMediaMid || m.meta.songId)).reverse()
      
      log.info('[MusicMultiAddModal] QQ歌单添加开始', {
        toListId,
        songCount: songMids.length,
        songMids,
        songSources: selectedList.map(m => m.source),
      })
      
      txApi.addSongToPlaylist(toListId, songMids).then(() => {
        if (listInfo.dirid === 201) {
          for (const music of selectedList) {
            const txSongId = (music.meta as any).id
            const isNumericId = txSongId && /^\d+$/.test(String(txSongId))
            const likeKey = isNumericId ? String(txSongId) : String(music.meta.mid || music.meta.songId)
            addTxLikedSong(likeKey)
          }
        }
        clearListDetailCache('tx', toListId)
        global.app_event.playlist_updated({ source: 'tx', listId: toListId })
      }).then(() => {
        onAdded?.()
        toast(t('list_edit_action_tip_add_success'))
        log.info('[MusicMultiAddModal] QQ歌单添加成功', { toListId, songCount: songMids.length })
      }).catch((err) => {
        log.error('[MusicMultiAddModal] QQ歌单添加失败', {
          error: err.message || err,
          toListId,
          songCount: songMids.length,
        })
        toast(err.message || t('list_edit_action_tip_add_failed'))
      })
      return
    }
    if (playlistType === 'kg') {
      if (!selectedList.length) {
        log.error('[MusicMultiAddModal] 酷狗歌单添加失败: selectedList 为空')
        return
      }

      const cookie = settingState.setting['common.kg_cookie'] || ''
      if (!cookie) {
        toast('请先在设置中登录酷狗账号')
        return
      }

      const nonKgSongs = selectedList.filter(m => m.source !== 'kg');
      if (nonKgSongs.length > 0) {
        log.error('[MusicMultiAddModal] 酷狗歌单添加失败: 部分歌曲来源不是酷狗', {
          nonKgCount: nonKgSongs.length,
          nonKgSongs: nonKgSongs.map(m => ({
            name: m.name,
            source: m.source,
          })),
          note: '酷狗歌单只能添加酷狗音乐的歌曲',
        })
        toast(`酷狗歌单只能添加酷狗音乐的歌曲，有${nonKgSongs.length}首歌曲不支持跨平台添加`)
        return;
      }

      const invalidSongs = selectedList.filter(m => !m.meta.hash && !m.meta.songId);
      if (invalidSongs.length > 0) {
        log.error('[MusicMultiAddModal] 酷狗歌单添加失败: 部分歌曲 hash 为空', {
          invalidCount: invalidSongs.length,
          invalidSongs: invalidSongs.map(m => ({
            name: m.name,
            source: m.source,
            meta: m.meta,
          })),
        })
        toast(`${invalidSongs.length}首歌曲 hash 为空，无法添加`)
        return;
      }

      const toListId = String(listInfo.id).replace('kg__', '')
      const listid = Number(toListId)

      log.info('[MusicMultiAddModal] 酷狗歌单添加开始', {
        toListId: listid,
        songCount: selectedList.length,
        songNames: selectedList.map(m => m.name),
      })

      const addSongsSequentially = async () => {
        let successCount = 0
        for (const music of selectedList) {
          try {
            const songInfo = {
              name: music.name,
              hash: music.meta.hash || '',
              album_id: Number(music.meta.albumId) || 0,
              mixsongid: Number(music.meta.mixSongId || music.meta.songId) || 0,
            }
            await kgApi.addSongToPlaylist(cookie, listid, songInfo)
            successCount++
            log.info('[MusicMultiAddModal] 酷狗歌单添加单首歌曲成功', {
              songName: music.name,
              successCount,
            })
            if (music.meta.fee !== undefined) {
              addKgLikedSong(String(music.meta.songId || music.meta.hash))
            }
          } catch (err: any) {
            log.error('[MusicMultiAddModal] 酷狗歌单添加单首歌曲失败', {
              songName: music.name,
              songHash: music.meta.hash,
              songId: music.meta.songId,
              error: err.message || err,
              stack: err.stack,
              listid,
            })
          }
        }
        return successCount
      }

      addSongsSequentially().then((successCount) => {
        onAdded?.()
        if (successCount === selectedList.length) {
          toast(t('list_edit_action_tip_add_success'))
        } else {
          toast(`成功添加 ${successCount}/${selectedList.length} 首歌曲`)
        }
        global.app_event.playlist_updated({ source: 'kg', listId: toListId })
        log.info('[MusicMultiAddModal] 酷狗歌单添加完成', { toListId: listid, successCount, total: selectedList.length })
      }).catch((err) => {
        log.error('[MusicMultiAddModal] 酷狗歌单添加失败', {
          error: err.message || err,
          toListId: listid,
          songCount: selectedList.length,
        })
        toast(err.message || t('list_edit_action_tip_add_failed'))
      })
      return
    }
    // 多选「移动」= 先从源列表删除选中歌曲，再添加到目标列表；
    // 多选「添加」= 仅添加到目标列表。两者共用底层 listMusicMove / listMusicAdd。
    // 之前这里只有 addListMusics，isMove 分支被完全忽略，导致本地歌曲「移动」退化为「复制」（源列表不删除）。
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
        toast(doMove ? t('list_edit_action_tip_move_success') : t('list_edit_action_tip_add_success'))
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
          <View style={{ flexDirection: 'row', justifyContent: 'center', paddingVertical: 10, flexWrap: 'wrap' }}>
            <Button onPress={() => handlePlaylistTypeChange('local')} style={{ marginRight: 10, marginBottom: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: playlistType === 'local' ? theme['c-button-background-active'] : theme['c-button-background'] }}>
              <Text color={theme['c-button-font']}>本地歌单</Text>
            </Button>
            <Button onPress={() => handlePlaylistTypeChange('wy')} style={{ marginRight: 10, marginBottom: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: playlistType === 'wy' ? theme['c-button-background-active'] : theme['c-button-background'] }}>
              <Text color={theme['c-button-font']}>网易歌单</Text>
            </Button>
            <Button onPress={() => handlePlaylistTypeChange('tx')} style={{ marginRight: 10, marginBottom: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: playlistType === 'tx' ? theme['c-button-background-active'] : theme['c-button-background'] }}>
              <Text color={theme['c-button-font']}>QQ歌单</Text>
            </Button>
            <Button onPress={() => handlePlaylistTypeChange('kg')} style={{ marginBottom: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 4, backgroundColor: playlistType === 'kg' ? theme['c-button-background-active'] : theme['c-button-background'] }}>
              <Text color={theme['c-button-font']}>酷狗歌单</Text>
            </Button>
          </View>
          <List listId={selectInfo.listId} onPress={handleSelect} playlistType={playlistType} />
        </>
      ) : null}
    </Dialog>
  );
})
