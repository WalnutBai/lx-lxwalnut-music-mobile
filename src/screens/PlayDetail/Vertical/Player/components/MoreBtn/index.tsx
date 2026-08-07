import {createStyle, toast} from '@/utils/tools'
import { View, TouchableOpacity } from 'react-native'
import PlayModeBtn from './PlayModeBtn'
import MusicAddBtn from './MusicAddBtn'
import DesktopLyricBtn from './DesktopLyricBtn'
import CommentBtn from './CommentBtn'
import {memo, useRef, useCallback} from 'react'
import Btn from './Btn'
import { type Position } from '@/screens/Home/Views/Mylist/MusicList/ListMenu'
import PlayDetailMenu, { type PlayDetailMenuType, type SelectInfo } from '@/screens/PlayDetail/components/PlayDetailMenu'
import playerState from '@/store/player/state'
import { handleDislikeMusic, handleShare, handleShowMusicSourceDetail, handleClearMusicCache } from '@/screens/Home/Views/Mylist/MusicList/listAction'
import {handleLikeMusic, handleTxLikeMusic, handleKgLikeMusic, handleShowAlbumDetail, handleShowArtistDetail} from '@/components/OnlineList/listAction'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import MusicDownloadModal, { type MusicDownloadModalType } from '@/screens/Home/Views/Mylist/MusicList/MusicDownloadModal'
import settingState from '@/store/setting/state'
import {getMvUrl as getWyMvUrl} from "@/utils/musicSdk/wy/mv.js";
import {getMvUrl as getTxMvUrl} from "@/utils/musicSdk/tx/mv.js";
import {getMvUrl as getKgMvUrl} from "@/utils/musicSdk/kg/mv.js";
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import DebugPlayModal, { type DebugPlayModalType } from '@/screens/PlayDetail/components/DebugPlayModal'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { usePlayMusicInfo } from '@/store/player/hook'
import MetadataEditModal, { type MetadataEditType } from '@/components/MetadataEditModal'
import FileInfoModal, { type FileInfoModalType } from '@/screens/Home/Views/LocalMusic/components/FileInfoModal'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'

const parseInterval = (interval: string | number | null | undefined): number => {
  // 本地歌曲的 MusicInfo.interval 直接是秒数(number)；在线歌曲是 "mm:ss" 字符串
  if (typeof interval === 'number') return interval
  if (interval == null || typeof interval !== 'string') return 0
  const parts = interval.split(':').map(Number)
  if (parts.some((n) => isNaN(n))) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}


export default memo(({ componentId }: { componentId: string }) => {
  const menuRef = useRef<PlayDetailMenuType>(null);
  const moreBtnRef = useRef<TouchableOpacity>(null);
  const musicAddModalRef = useRef<MusicAddModalType>(null);
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null);
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null);
  const debugPlayModalRef = useRef<DebugPlayModalType>(null);
  const metadataEditRef = useRef<MetadataEditType>(null);
  const fileInfoModalRef = useRef<FileInfoModalType>(null);
  const playMusicInfo = usePlayMusicInfo();
  const isOneDrive = isOneDriveMusicInfo(playMusicInfo.musicInfo);

  const handleShowMenu = useCallback(() => {
    const musicInfo = playerState.playMusicInfo.musicInfo;
    if (!musicInfo) return;

    moreBtnRef.current?.measure((fx, fy, width, height, px, py) => {
      const position: Position = {
        x: Math.ceil(px),
        y: Math.ceil(py),
        w: Math.ceil(width),
        h: Math.ceil(height),
      };
      menuRef.current?.show({ musicInfo: 'progress' in musicInfo ? musicInfo.metadata.musicInfo : musicInfo }, position);
    });
  }, []);

  const onAdd = (info: SelectInfo) => {
    musicAddModalRef.current?.show({
      musicInfo: info.musicInfo,
      isMove: false,
      listId: playerState.playMusicInfo.listId!,
    });
  };

  const onDownload = (info: SelectInfo) => {
    if (settingState.setting['download.enable']) {
      musicDownloadModalRef.current?.show(info.musicInfo);
    }
  };

  const onCopyName = (info: SelectInfo) => {
    handleShare(info.musicInfo);
  };

  const onArtistDetail = (info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      handleShowArtistDetail(componentId, info.musicInfo);
    }
  };

  const onAlbumDetail = (info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      handleShowAlbumDetail(componentId, info.musicInfo);
    }
  };

  const onSimilarSongs = (info: SelectInfo) => {
    similarSongsModalRef.current?.show(info.musicInfo);
  };

  const onMusicSourceDetail = (info: SelectInfo) => {
    void handleShowMusicSourceDetail(info.musicInfo);
  };

  const onDislikeMusic = (info: SelectInfo) => {
    void handleDislikeMusic(info.musicInfo);
  };

  const onPlayMv = useCallback((info: SelectInfo) => {
    if (global.lx.isEnableLog) console.log('[MV] 点击播放MV, source:', info.musicInfo.source, 'musicInfo:', info.musicInfo)
    
    if (info.musicInfo.source === 'wy') {
      const mvId = info.musicInfo.meta.mv;
      if (!mvId) {
        if (global.lx.isEnableLog) console.log('[MV] 网易云: 无MV ID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] 网易云: 获取MV URL, mvId:', mvId)
      getWyMvUrl(mvId).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] 网易云: 获取MV URL成功:', data)
        global.app_event.showVideoPlayer(data.url);
      }).catch(err => {
        console.error('[MV] 网易云: 获取MV失败:', err)
        toast(err.message || '获取MV失败');
      });
    } else if (info.musicInfo.source === 'tx') {
      const vid = info.musicInfo.meta.vid;
      if (!vid) {
        if (global.lx.isEnableLog) console.log('[MV] QQ: 无VID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] QQ: 获取MV URL, vid:', vid)
      getTxMvUrl(vid).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] QQ: 获取MV URL成功:', data)
        global.app_event.showVideoPlayer(data.url);
      }).catch(err => {
        console.error('[MV] QQ: 获取MV失败:', err)
        toast(err.message || '获取MV失败');
      });
    } else if (info.musicInfo.source === 'kg') {
      const mixSongId = info.musicInfo.meta.mixSongId || info.musicInfo.mixSongId || info.musicInfo.meta.songId;
      const songName = info.musicInfo.name;
      const singerName = info.musicInfo.singer;
      if (!mixSongId) {
        if (global.lx.isEnableLog) console.log('[MV] 酷狗: 无mixSongId')
        toast('无法获取歌曲ID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] 酷狗: 开始获取MV, mixSongId:', mixSongId, 'songName:', songName, 'singerName:', singerName)
      getKgMvUrl(String(mixSongId), songName, singerName).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] 酷狗: 获取MV URL成功:', data)
        if (data && data.url) {
          global.app_event.showVideoPlayer(data.url);
        } else {
          if (global.lx.isEnableLog) console.log('[MV] 酷狗: 返回数据无URL:', data)
          toast('获取MV链接失败')
        }
      }).catch(err => {
        console.error('[MV] 酷狗: 获取MV失败:', err)
        toast(err.message || '该歌曲暂无MV');
      });
    }
  }, []);

  const onLike = (info: SelectInfo) => {
    if (info.musicInfo.source === 'wy') {
      handleLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline);
    } else if (info.musicInfo.source === 'tx') {
      handleTxLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline);
    } else if (info.musicInfo.source === 'kg') {
      handleKgLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline);
    }
  };

  const onClearCache = (info: SelectInfo) => {
    void handleClearMusicCache(info.musicInfo);
  };

  const onDebugPlay = (info: SelectInfo) => {
    debugPlayModalRef.current?.show();
  };

  const onEditTag = (info: SelectInfo) => {
    const meta = info.musicInfo.meta as LX.Music.MusicInfoMeta_local;
    const filePath = meta.filePath;
    if (!filePath) return;
    metadataEditRef.current?.show(filePath, info.musicInfo);
  };

  const onFileInfo = (info: SelectInfo) => {
    const meta = info.musicInfo.meta as LX.Music.MusicInfoMeta_local;
    const filePath = meta.filePath;
    if (!filePath) return;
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
    };
    fileInfoModalRef.current?.show(song);
  };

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
        onAdd={onAdd}
        onLike={onLike}
        onDownload={onDownload}
        onCopyName={onCopyName}
        onArtistDetail={onArtistDetail}
        onAlbumDetail={onAlbumDetail}
        onSimilarSongs={onSimilarSongs}
        onMusicSourceDetail={onMusicSourceDetail}
        onDislikeMusic={onDislikeMusic}
        onPlayMv={onPlayMv}
        onClearCache={onClearCache}
        onDebugPlay={onDebugPlay}
        onEditTag={onEditTag}
        onFileInfo={onFileInfo}
      />
      <MusicAddModal ref={musicAddModalRef} />
      {settingState.setting['download.enable'] && <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={() => {}} />}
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
