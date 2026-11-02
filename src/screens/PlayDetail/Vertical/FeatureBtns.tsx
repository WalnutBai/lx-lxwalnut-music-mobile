import { memo, useRef, useCallback, useState, useEffect } from 'react'
import { View, TouchableOpacity, Alert } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { createStyle, toast } from '@/utils/tools'
import { usePlayerForeground } from '@/screens/PlayDetail/usePlayerInk'
import { scaleSizeW } from '@/utils/pixelRatio'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import playerState from '@/store/player/state'
import { useSettingValue } from '@/store/setting/hook'
import PlayDetailMenu, { type PlayDetailMenuType, type SelectInfo } from '@/screens/PlayDetail/components/PlayDetailMenu'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, { type MusicDownloadModalType } from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import DebugPlayModal, { type DebugPlayModalType } from '@/screens/PlayDetail/components/DebugPlayModal'
import { toggleDesktopLyricLock } from '@/core/desktopLyric'
import { updateSetting } from '@/core/common'
import settingState from '@/store/setting/state'
import { handleDislikeMusic, handleShare, handleShowMusicSourceDetail, handleClearMusicCache } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { isWebDAVMusicInfo } from '@/utils/webdav'
import { handleWebDAVDownload } from '@/screens/Home/Views/WebDAV/WebDAVListAction'
import { usePlayMusicInfo } from '@/store/player/hook'
import { type Position } from '@/screens/Home/Views/Mylist/MusicList/ListMenu'
import MetadataEditModal, { type MetadataEditType } from '@/components/MetadataEditModal'
import FileInfoModal, { type FileInfoModalType } from '@/screens/Home/Views/LocalMusic/components/FileInfoModal'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'
import { openMvFromMusicInfo } from '@/core/mv'
import { useWindowDimensions } from 'react-native'

const BTN_SIZE = scaleSizeW(42)

const parseInterval = (interval: string | number | null | undefined): number => {
  if (typeof interval === 'number') return interval
  if (interval == null || typeof interval !== 'string') return 0
  const parts = interval.split(':').map(Number)
  if (parts.some((n) => isNaN(n))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}

const OFF_OPACITY = 0.55

export default memo(({ componentId }: { componentId: string }) => {
  const foreground = usePlayerForeground()
  const { height: winHeight } = useWindowDimensions()
  const isSmallWindow = winHeight < 700
  const menuRef = useRef<PlayDetailMenuType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const desktopLyricEnableRef = useRef<DesktopLyricEnableType>(null)
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
  const debugPlayModalRef = useRef<DebugPlayModalType>(null)
  const metadataEditRef = useRef<MetadataEditType>(null)
  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const moreBtnRef = useRef<TouchableOpacity>(null)
  const playMusicInfo = usePlayMusicInfo()
  const isOneDrive = isOneDriveMusicInfo(playMusicInfo.musicInfo)
  const enabledLyric = useSettingValue('desktopLyric.enable')

  const handleLyricPress = useCallback(() => {
    desktopLyricEnableRef.current?.setEnabled(!enabledLyric)
  }, [enabledLyric])

  const handleDownloadPress = useCallback(() => {
    const info = playerState.playMusicInfo.musicInfo
    if (!info) return
    const musicInfo = 'progress' in info ? info.metadata.musicInfo : info
    if (isWebDAVMusicInfo(musicInfo)) {
      toast('正在下载...', 'short')
      void handleWebDAVDownload(musicInfo as unknown as LX.WebDAV.MusicInfo).then((newPicUrl) => {
        if (newPicUrl) toast('下载完成', 'short')
      }).catch(() => {
        toast('下载失败', 'short')
      })
      return
    }
    if (settingState.setting['download.enable']) {
      musicDownloadModalRef.current?.show(musicInfo)
    }
  }, [])

  const handleCommentPress = useCallback(() => {
    navigations.pushCommentScreen(componentId)
  }, [componentId])

  const handleShowMenu = useCallback(() => {
    const musicInfo = playerState.playMusicInfo.musicInfo
    if (!musicInfo) return
    moreBtnRef.current?.measure((fx, fy, width, height, px, py) => {
      const position: Position = {
        x: Math.ceil(px),
        y: Math.ceil(py),
        w: Math.ceil(width),
        h: Math.ceil(height),
      }
      menuRef.current?.show({ musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo }, position)
    })
  }, [])

  const handleAddPress = useCallback(() => {
    const musicInfo = playerState.playMusicInfo.musicInfo
    if (!musicInfo) return
    musicAddModalRef.current?.show({
      musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo,
      isMove: false,
      listId: playerState.playMusicInfo.listId!,
    })
  }, [])




  const onCopyName = useCallback((info: SelectInfo) => {
    handleShare(info.musicInfo)
  }, [])


  const onSimilarSongs = useCallback((info: SelectInfo) => {
    similarSongsModalRef.current?.show(info.musicInfo)
  }, [])

  const onMusicSourceDetail = useCallback((info: SelectInfo) => {
    void handleShowMusicSourceDetail(info.musicInfo)
  }, [])


  const onPlayMv = useCallback((info: SelectInfo) => {
    void openMvFromMusicInfo(info.musicInfo)
  }, [])
  const onClearCache = useCallback((info: SelectInfo) => {
    void handleClearMusicCache(info.musicInfo)
  }, [])

  const onDebugPlay = useCallback((info: SelectInfo) => {
    debugPlayModalRef.current?.show()
  }, [])

  const onEditTag = useCallback((info: SelectInfo) => {
    const meta = info.musicInfo.meta as LX.Music.MusicInfoMeta_local
    const filePath = meta.filePath
    if (!filePath) return
    metadataEditRef.current?.show(filePath, info.musicInfo)
  }, [])

  const onFileInfo = useCallback((info: SelectInfo) => {
    const meta = info.musicInfo.meta as LX.Music.MusicInfoMeta_local
    const filePath = meta.filePath
    if (!filePath) return
    const song: LocalSong = {
      id: info.musicInfo.id,
      name: info.musicInfo.name,
      singer: info.musicInfo.singer,
      album: meta.albumName ?? '',
      albumKey: `${meta.albumName || '未知专辑'} + ${info.musicInfo.singer || '未知歌手'}`,
      path: filePath,
      folder: filePath.substring(0, filePath.lastIndexOf('/')),
      duration: parseInterval(info.musicInfo.interval),
      size: 0,
      ctime: 0,
      picUrl: meta.picUrl ?? '',
      source: 'scan',
      quality: meta.quality,
    }
    fileInfoModalRef.current?.show(song)
  }, [])

  return (
    <View style={[styles.container, isSmallWindow && { paddingVertical: 6 }]}>
      <TouchableOpacity style={styles.btnItem} onPress={handleLyricPress} activeOpacity={0.6}>
        <SvgIcon name="lyric" color={foreground} style={{ opacity: enabledLyric ? 1 : OFF_OPACITY }} rawSize={BTN_SIZE * 0.55} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleAddPress} activeOpacity={0.6}>
        <Icon name="add-music" color={foreground} rawSize={BTN_SIZE * 0.6} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleDownloadPress} activeOpacity={0.6}>
        <Icon name="download-2" color={foreground} rawSize={BTN_SIZE * 0.55} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleCommentPress} activeOpacity={0.6}>
        <Icon name="comment" color={foreground} rawSize={BTN_SIZE * 0.6} />
      </TouchableOpacity>
      <TouchableOpacity ref={moreBtnRef} style={styles.btnItem} onPress={handleShowMenu} activeOpacity={0.6}>
        <Icon name="dots-vertical" color={foreground} rawSize={BTN_SIZE * 0.6} />
      </TouchableOpacity>
      <PlayDetailMenu
        ref={menuRef}
        onCopyName={onCopyName}
        onMusicSourceDetail={onMusicSourceDetail}
        onSimilarSongs={onSimilarSongs}
        onPlayMv={onPlayMv}
        onClearCache={onClearCache}
        onDebugPlay={onDebugPlay}
        onEditTag={onEditTag}
        onFileInfo={onFileInfo}
      />
      <MusicAddModal ref={musicAddModalRef} />
      {settingState.setting['download.enable'] && <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={() => {}} />}
      <DesktopLyricEnable ref={desktopLyricEnableRef} />
      <SimilarSongsModal ref={similarSongsModalRef} />
      <DebugPlayModal ref={debugPlayModalRef} />
      <MetadataEditModal ref={metadataEditRef} onUpdate={() => {}} />
      <FileInfoModal ref={fileInfoModalRef} />
    </View>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 8,
    paddingVertical: 16,
  },
  btnItem: {
    width: BTN_SIZE,
    height: BTN_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
