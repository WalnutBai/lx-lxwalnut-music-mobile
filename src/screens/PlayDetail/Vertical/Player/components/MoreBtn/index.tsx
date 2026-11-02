import { createStyle } from '@/utils/tools'
import { View, TouchableOpacity } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import DesktopLyricBtn from './DesktopLyricBtn'
import CommentBtn from './CommentBtn'
import { memo, useRef, useCallback } from 'react'
import Btn from './Btn'
import { type Position } from '@/screens/Home/Views/Mylist/MusicList/ListMenu'
import PlayDetailMenu, {
  type PlayDetailMenuType,
  type SelectInfo,
} from '@/screens/PlayDetail/components/PlayDetailMenu'
import playerState from '@/store/player/state'
import {
  handleShare,
  handleShowMusicSourceDetail,
  handleClearMusicCache,
} from '@/screens/Home/Views/Mylist/MusicList/listAction'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, {
  type MusicDownloadModalType,
} from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import settingState from '@/store/setting/state'
import { openMvFromMusicInfo } from '@/core/mv'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import DebugPlayModal, {
  type DebugPlayModalType,
} from '@/screens/PlayDetail/components/DebugPlayModal'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { usePlayMusicInfo } from '@/store/player/hook'
import MetadataEditModal, { type MetadataEditType } from '@/components/MetadataEditModal'
import FileInfoModal, {
  type FileInfoModalType,
} from '@/screens/Home/Views/LocalMusic/components/FileInfoModal'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'

const parseInterval = (interval: string | number | null | undefined): number => {
  if (typeof interval === 'number') return interval
  if (interval == null || typeof interval !== 'string') return 0
  const parts = interval.split(':').map(Number)
  if (parts.some((n) => isNaN(n))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}

export default memo(({ componentId }: { componentId: string }) => {
  const menuRef = useRef<PlayDetailMenuType>(null)
  const moreBtnRef = useRef<TouchableOpacity>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
  const debugPlayModalRef = useRef<DebugPlayModalType>(null)
  const metadataEditRef = useRef<MetadataEditType>(null)
  const fileInfoModalRef = useRef<FileInfoModalType>(null)
  const playMusicInfo = usePlayMusicInfo()
  const isOneDrive = isOneDriveMusicInfo(playMusicInfo.musicInfo)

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
      menuRef.current?.show(
        { musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo },
        position
      )
    })
  }, [])

  const onCopyName = (info: SelectInfo) => {
    handleShare(info.musicInfo)
  }

  const onSimilarSongs = (info: SelectInfo) => {
    similarSongsModalRef.current?.show(info.musicInfo)
  }

  const onMusicSourceDetail = (info: SelectInfo) => {
    void handleShowMusicSourceDetail(info.musicInfo)
  }

  const onPlayMv = useCallback((info: SelectInfo) => {
    void openMvFromMusicInfo(info.musicInfo)
  }, [])

  const onClearCache = (info: SelectInfo) => {
    void handleClearMusicCache(info.musicInfo)
  }

  const onDebugPlay = (info: SelectInfo) => {
    debugPlayModalRef.current?.show()
  }

  const onEditTag = (info: SelectInfo) => {
    const meta = info.musicInfo.meta as LX.Music.MusicInfoMeta_local
    const filePath = meta.filePath
    if (!filePath) return
    metadataEditRef.current?.show(filePath, info.musicInfo)
  }

  const onFileInfo = (info: SelectInfo) => {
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
  }

  return (
    <>
      <View style={styles.container}>
        <DesktopLyricBtn />
        <MusicAddBtn />
        <PlayModeBtn />
        {isOneDrive ? null : <CommentBtn />}
        <Btn icon="dots-vertical" onPress={handleShowMenu} ref={moreBtnRef} />
      </View>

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
      {settingState.setting['download.enable'] && (
        <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={() => {}} />
      )}
      <SimilarSongsModal ref={similarSongsModalRef} />
      <DebugPlayModal ref={debugPlayModalRef} />
      <MetadataEditModal ref={metadataEditRef} onUpdate={() => {}} />
      <FileInfoModal ref={fileInfoModalRef} />
    </>
  )
})

const styles = createStyle({
  container: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
})
