import { memo, useRef, useCallback, useState, useEffect } from 'react'
import { View, TouchableOpacity, Alert } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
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
import { handleLikeMusic, handleTxLikeMusic, handleKgLikeMusic, handleShowAlbumDetail, handleShowArtistDetail } from '@/components/OnlineList/listAction'
import { isOneDriveMusicInfo } from '@/core/oneDrive/utils'
import { isWebDAVMusicInfo } from '@/utils/webdav'
import { handleWebDAVDownload } from '@/screens/Home/Views/WebDAV/WebDAVListAction'
import { usePlayMusicInfo } from '@/store/player/hook'
import { type Position } from '@/screens/Home/Views/Mylist/MusicList/ListMenu'
import MetadataEditModal, { type MetadataEditType } from '@/components/MetadataEditModal'
import FileInfoModal, { type FileInfoModalType } from '@/screens/Home/Views/LocalMusic/components/FileInfoModal'
import type { LocalSong } from '@/screens/Home/Views/LocalMusic/types'
import { getMvUrl as getWyMvUrl } from '@/utils/musicSdk/wy/mv.js'
import { getMvUrl as getTxMvUrl } from '@/utils/musicSdk/tx/mv.js'
import { getMvUrl as getKgMvUrl } from '@/utils/musicSdk/kg/mv.js'
import { useWindowSize } from '@/utils/hooks'

const BTN_SIZE = scaleSizeW(42)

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
  const theme = useTheme()
  const iconOpacity = 0.7
  const { height: winHeight } = useWindowSize()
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

  const onAdd = useCallback((info: SelectInfo) => {
    musicAddModalRef.current?.show({
      musicInfo: info.musicInfo,
      isMove: false,
      listId: playerState.playMusicInfo.listId!,
    })
  }, [])

  const onLike = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source === 'wy') {
      handleLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    } else if (info.musicInfo.source === 'tx') {
      handleTxLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    } else if (info.musicInfo.source === 'kg') {
      handleKgLikeMusic(info.musicInfo as LX.Music.MusicInfoOnline)
    }
  }, [])

  const onDownload = useCallback((info: SelectInfo) => {
    if (isWebDAVMusicInfo(info.musicInfo)) {
      toast('正在下载...', 'short')
      void handleWebDAVDownload(info.musicInfo as unknown as LX.WebDAV.MusicInfo).then((newPicUrl) => {
        if (newPicUrl) toast('下载完成', 'short')
      }).catch(() => {
        toast('下载失败', 'short')
      })
      return
    }
    if (settingState.setting['download.enable']) {
      musicDownloadModalRef.current?.show(info.musicInfo)
    }
  }, [])

  const onCopyName = useCallback((info: SelectInfo) => {
    handleShare(info.musicInfo)
  }, [])

  const onArtistDetail = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      handleShowArtistDetail(componentId, info.musicInfo)
    }
  }, [componentId])

  const onAlbumDetail = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      handleShowAlbumDetail(componentId, info.musicInfo)
    }
  }, [componentId])

  const onSimilarSongs = useCallback((info: SelectInfo) => {
    similarSongsModalRef.current?.show(info.musicInfo)
  }, [])

  const onMusicSourceDetail = useCallback((info: SelectInfo) => {
    void handleShowMusicSourceDetail(info.musicInfo)
  }, [])

  const onDislikeMusic = useCallback((info: SelectInfo) => {
    void handleDislikeMusic(info.musicInfo)
  }, [])

  const onPlayMv = useCallback((info: SelectInfo) => {
    if (global.lx.isEnableLog) console.log('[MV] 点击播放MV, source:', info.musicInfo.source, 'musicInfo:', info.musicInfo)
    
    if (info.musicInfo.source === 'wy') {
      const mvId = info.musicInfo.meta.mv
      if (!mvId) {
        if (global.lx.isEnableLog) console.log('[MV] 网易云: 无MV ID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] 网易云: 获取MV URL, mvId:', mvId)
      getWyMvUrl(mvId).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] 网易云: 获取MV URL成功:', data)
        global.app_event.showVideoPlayer(data.url)
      }).catch(err => {
        console.error('[MV] 网易云: 获取MV失败:', err)
        toast(err.message || '获取MV失败')
      })
    } else if (info.musicInfo.source === 'tx') {
      const vid = info.musicInfo.meta.vid
      if (!vid) {
        if (global.lx.isEnableLog) console.log('[MV] QQ: 无VID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] QQ: 获取MV URL, vid:', vid)
      getTxMvUrl(vid).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] QQ: 获取MV URL成功:', data)
        global.app_event.showVideoPlayer(data.url)
      }).catch(err => {
        console.error('[MV] QQ: 获取MV失败:', err)
        toast(err.message || '获取MV失败')
      })
    } else if (info.musicInfo.source === 'kg') {
      const mixSongId = info.musicInfo.meta.mixSongId || info.musicInfo.mixSongId || info.musicInfo.meta.songId
      const songName = info.musicInfo.name
      const singerName = info.musicInfo.singer
      if (!mixSongId) {
        if (global.lx.isEnableLog) console.log('[MV] 酷狗: 无mixSongId')
        toast('无法获取歌曲ID')
        return
      }
      if (global.lx.isEnableLog) console.log('[MV] 酷狗: 开始获取MV, mixSongId:', mixSongId, 'songName:', songName, 'singerName:', singerName)
      getKgMvUrl(String(mixSongId), songName, singerName).then(data => {
        if (global.lx.isEnableLog) console.log('[MV] 酷狗: 获取MV URL成功:', data)
        if (data && data.url) {
          global.app_event.showVideoPlayer(data.url)
        } else {
          if (global.lx.isEnableLog) console.log('[MV] 酷狗: 返回数据无URL:', data)
          toast('获取MV链接失败')
        }
      }).catch(err => {
        console.error('[MV] 酷狗: 获取MV失败:', err)
        toast(err.message || '该歌曲暂无MV')
      })
    }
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
    // 先弹窗，size / 修改时间由 FileInfoModal 内部 stat 补全
    fileInfoModalRef.current?.show(song)
  }, [])

  return (
    <View style={[styles.container, isSmallWindow && { paddingVertical: 6 }]}>
      <TouchableOpacity style={styles.btnItem} onPress={handleLyricPress} activeOpacity={0.6}>
        <SvgIcon name="lyric" color={enabledLyric ? theme['c-primary'] : theme['c-font']} style={{ opacity: enabledLyric ? 1 : iconOpacity }} rawSize={BTN_SIZE * 0.55} />
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleAddPress} activeOpacity={0.6}>
        <View style={{ opacity: iconOpacity }}><Icon name="add-music" color={theme['c-font']} rawSize={BTN_SIZE * 0.6} /></View>
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleDownloadPress} activeOpacity={0.6}>
        <View style={{ opacity: iconOpacity }}><Icon name="download-2" color={theme['c-font']} rawSize={BTN_SIZE * 0.55} /></View>
      </TouchableOpacity>
      <TouchableOpacity style={styles.btnItem} onPress={handleCommentPress} activeOpacity={0.6}>
        <View style={{ opacity: iconOpacity }}><Icon name="comment" color={theme['c-font']} rawSize={BTN_SIZE * 0.6} /></View>
      </TouchableOpacity>
      <TouchableOpacity ref={moreBtnRef} style={styles.btnItem} onPress={handleShowMenu} activeOpacity={0.6}>
        <View style={{ opacity: iconOpacity }}><Icon name="dots-vertical" color={theme['c-font']} rawSize={BTN_SIZE * 0.6} /></View>
      </TouchableOpacity>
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
