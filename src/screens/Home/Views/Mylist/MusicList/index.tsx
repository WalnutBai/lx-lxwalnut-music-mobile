import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import listState from '@/store/list/state'
import songlistState from '@/store/songlist/state'
import { useActiveListId } from '@/store/list/hook'
import settingState from '@/store/setting/state'
import ListMenu, { type ListMenuType, type Position, type SelectInfo } from './ListMenu'
import {
  handleDislikeMusic,
  handlePlay,
  handlePlayLater,
  handleRemove,
  handleShare,
  handleShowMusicSourceDetail,
  handleUpdateMusicInfo,
  handleUpdateMusicPosition,
  handleClearMusicCache,
} from './listAction'
import List, { type ListType } from './List'
import ListMusicAdd, {
  type MusicAddModalType as ListMusicAddType,
} from '@/components/MusicAddModal'
import ListMusicMultiAdd, {
  type MusicMultiAddModalType as ListAddMultiType,
} from '@/components/MusicMultiAddModal'
import { createStyle, toast } from '@/utils/tools'
import { logListHead } from '@/utils/debugLog'
import { isWebDAVMusicInfo } from '@/utils/webdav'
import { getListDetail } from '@/core/songlist'
import { getSourceListIdentity } from '@/core/syncSourceList'
import {
  handleWebDAVDownload,
  handleWebDAVBatchDownload,
} from '@/screens/Home/Views/WebDAV/WebDAVListAction'
import { type LayoutChangeEvent, PanResponder, TouchableOpacity, View } from 'react-native'
import ActiveList, { type ActiveListType } from './ActiveList'
import Header from '@/screens/SonglistDetail/Header'
import MultipleModeBar, { type SelectMode, type MultipleModeBarType } from './MultipleModeBar'
import ListSearchBar, { type ListSearchBarType } from './ListSearchBar'
import ListMusicSearch, { type ListMusicSearchType } from './ListMusicSearch'
import MusicPositionModal, { type MusicPositionModalType } from './MusicPositionModal'
import MetadataEditModal, {
  type MetadataEditType,
  type MetadataEditProps,
} from '@/components/MetadataEditModal'
import MusicDownloadModal, { type MusicDownloadModalType } from './MusicDownloadModal'
import BatchDownloadModal, {
  type BatchDownloadModalType,
} from '@/components/OnlineList/BatchDownloadModal'
import MusicToggleModal, { type MusicToggleModalType } from './MusicToggleModal'
import {
  handleShowAlbumDetail,
  handleShowArtistDetail,
} from '@/components/OnlineList/listAction.ts'
import { useSettingValue } from '@/store/setting/hook.ts'
import { updateSetting } from '@/core/common.ts'
import { getMvUrl as getWyMvUrl } from '@/utils/musicSdk/wy/mv.js'
import { getMvUrl as getTxMvUrl } from '@/utils/musicSdk/tx/mv.js'
import { getMvUrl as getKgMvUrl } from '@/utils/musicSdk/kg/mv.js'
import commonState from '@/store/common/state'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import syncSourceList from '@/core/syncSourceList'
import { playList } from '@/core/player/player'
import { getListMusics } from '@/core/list'
import { useI18n } from '@/lang'
import SonglistDetail from '@/screens/SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'

export interface MusicListProps {
  onBack?: () => void
}

export default ({ onBack }: MusicListProps) => {
  console.log(`[MusicList] 渲染 | onBack 已传入: ${typeof onBack === 'function'}`)
  const t = useI18n()
  const activeListRef = useRef<ActiveListType>(null)
  const listMusicSearchRef = useRef<ListMusicSearchType>(null)
  const listRef = useRef<ListType>(null)
  const multipleModeBarRef = useRef<MultipleModeBarType>(null)
  const listSearchBarRef = useRef<ListSearchBarType>(null)
  const listMusicAddRef = useRef<ListMusicAddType>(null)
  const listMusicMultiAddRef = useRef<ListAddMultiType>(null)
  const musicPositionModalRef = useRef<MusicPositionModalType>(null)
  const musicDownloadModalRef = useRef<MusicDownloadModalType>(null)
  const metadataEditTypeRef = useRef<MetadataEditType>(null)
  const listMenuRef = useRef<ListMenuType>(null)
  const musicToggleModalRef = useRef<MusicToggleModalType>(null)
  const similarSongsModalRef = useRef<SimilarSongsModalType>(null)
  const batchDownloadModalRef = useRef<BatchDownloadModalType>(null)
  const layoutHeightRef = useRef<number>(0)
  const isShowMultipleModeBar = useRef(false)
  const isShowSearchBarModeBar = useRef(false)
  const selectedInfoRef = useRef<SelectInfo>()

  // 左边缘右滑返回：左边缘起手时直接成为 responder（该区域无点击/滚动需求），
  // 非左边缘的触摸/滚动完全不干扰（onStartShouldSetPanResponder 返回 false）
  const EDGE_SWIPE_WIDTH = 30
  const SWIPE_BACK_THRESHOLD = 50
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt) => evt.nativeEvent.pageX <= EDGE_SWIPE_WIDTH,
      onMoveShouldSetPanResponder: (_evt, gestureState) => {
        const { dx, dy } = gestureState
        return Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)
      },
      onPanResponderRelease: (_evt, gestureState) => {
        const { dx, dy } = gestureState
        if (dx > SWIPE_BACK_THRESHOLD && Math.abs(dx) > Math.abs(dy) * 1.5) {
          console.log(`[MusicList] 右滑返回触发 onBack`)
          onBack?.()
        }
      },
    })
  ).current

  const showCover = useSettingValue('list.isShowCover')
  const currentListId = useActiveListId()
  const isCollected = useMemo(() => {
    const list = listState.allList.find((l) => l.id === currentListId)
    return list?.origin === 'collected' && !!list.source
  }, [currentListId])
  const handleToggleView = useCallback(() => {
    updateSetting({ 'list.isShowCover': !showCover })
  }, [showCover])

  const hancelMultiSelect = useCallback(() => {
    if (isShowSearchBarModeBar.current) {
      multipleModeBarRef.current?.setVisibleBar(false)
    } else activeListRef.current?.setVisibleBar(false)
    isShowMultipleModeBar.current = true
    multipleModeBarRef.current?.show()
    listRef.current?.setIsMultiSelectMode(true)
  }, [])
  const hancelExitSelect = useCallback(() => {
    if (isShowSearchBarModeBar.current) {
      multipleModeBarRef.current?.setVisibleBar(true)
    } else activeListRef.current?.setVisibleBar(true)
    multipleModeBarRef.current?.exitSelectMode()
    listRef.current?.setIsMultiSelectMode(false)
    isShowMultipleModeBar.current = false
  }, [])
  const hancelSwitchSelectMode = useCallback((mode: SelectMode) => {
    multipleModeBarRef.current?.setSwitchMode(mode)
    listRef.current?.setSelectMode(mode)
  }, [])
  const hancelScrollToTop = useCallback(() => {
    listRef.current?.scrollToTop()
  }, [])
  const handleBatchDownload = useCallback(() => {
    const selectedList = listRef.current?.getSelectedList() ?? []
    if (!selectedList.length) return
    const webdavList = selectedList.filter((m) =>
      isWebDAVMusicInfo(m)
    ) as unknown as LX.WebDAV.MusicInfo[]
    const otherList = selectedList.filter((m) => !isWebDAVMusicInfo(m))
    if (webdavList.length) void handleWebDAVBatchDownload(webdavList)
    if (otherList.length) {
      batchDownloadModalRef.current?.show(otherList)
    } else {
      hancelExitSelect()
    }
  }, [hancelExitSelect])
  const handleShowArtist = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      void handleShowArtistDetail(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        info.musicInfo
      )
    }
  }, [])

  const handleShowAlbum = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source !== 'local') {
      handleShowAlbumDetail(
        commonState.componentIds[commonState.componentIds.length - 1]?.id!,
        info.musicInfo
      )
    }
  }, [])

  const handlePlayMv = useCallback((info: SelectInfo) => {
    console.log('[MV] 点击播放MV, source:', info.musicInfo.source, 'musicInfo:', info.musicInfo)

    if (info.musicInfo.source === 'wy') {
      const mvId = info.musicInfo.meta.mv
      if (!mvId) {
        console.log('[MV] 网易云: 无MV ID')
        return
      }
      console.log('[MV] 网易云: 获取MV URL, mvId:', mvId)
      getWyMvUrl(mvId)
        .then((data) => {
          console.log('[MV] 网易云: 获取MV URL成功:', data)
          global.app_event.showVideoPlayer(data.url)
        })
        .catch((err) => {
          console.error('[MV] 网易云: 获取MV失败:', err instanceof Error ? err.message : err)
          toast(err.message || '获取MV失败')
        })
    } else if (info.musicInfo.source === 'tx') {
      const vid = info.musicInfo.meta.vid
      if (!vid) {
        console.log('[MV] QQ: 无VID')
        return
      }
      console.log('[MV] QQ: 获取MV URL, vid:', vid)
      getTxMvUrl(vid)
        .then((data) => {
          console.log('[MV] QQ: 获取MV URL成功:', data)
          global.app_event.showVideoPlayer(data.url)
        })
        .catch((err) => {
          console.error('[MV] QQ: 获取MV失败:', err instanceof Error ? err.message : err)
          toast(err.message || '获取MV失败')
        })
    } else if (info.musicInfo.source === 'kg') {
      const mixSongId =
        info.musicInfo.meta.mixSongId || info.musicInfo.mixSongId || info.musicInfo.meta.songId
      const songName = info.musicInfo.name
      const singerName = info.musicInfo.singer
      if (!mixSongId) {
        console.log('[MV] 酷狗: 无mixSongId')
        toast('无法获取歌曲ID')
        return
      }
      console.log(
        '[MV] 酷狗: 开始获取MV, mixSongId:',
        mixSongId,
        'songName:',
        songName,
        'singerName:',
        singerName
      )
      getKgMvUrl(String(mixSongId), songName, singerName)
        .then((data) => {
          console.log('[MV] 酷狗: 获取MV URL成功:', data)
          if (data && data.url) {
            global.app_event.showVideoPlayer(data.url)
          } else {
            console.log('[MV] 酷狗: 返回数据无URL:', data)
            toast('获取MV链接失败')
          }
        })
        .catch((err) => {
          console.error('[MV] 酷狗: 获取MV失败:', err instanceof Error ? err.message : err)
          toast(err.message || '该歌曲暂无MV')
        })
    }
  }, [])

  const showMenu = useCallback(
    (musicInfo: LX.Music.MusicInfo, index: number, position: Position) => {
      listMenuRef.current?.show(
        {
          musicInfo,
          index,
          listId: listState.activeListId,
          single: false,
          selectedList: listRef.current!.getSelectedList(),
        },
        position
      )
    },
    []
  )
  const handleShowSearch = useCallback(() => {
    isShowSearchBarModeBar.current = true
    if (isShowMultipleModeBar.current) {
      multipleModeBarRef.current?.setVisibleBar(false)
    } else activeListRef.current?.setVisibleBar(false)
    listSearchBarRef.current?.show()
  }, [])
  const handleExitSearch = useCallback(() => {
    isShowSearchBarModeBar.current = false
    listMusicSearchRef.current?.hide()
    listSearchBarRef.current?.hide()
    if (isShowMultipleModeBar.current) {
      multipleModeBarRef.current?.setVisibleBar(true)
    } else activeListRef.current?.setVisibleBar(true)
  }, [])
  const handleScrollToInfo = useCallback(
    (info: LX.Music.MusicInfo) => {
      listRef.current?.scrollToInfo(info)
      handleExitSearch()
    },
    [handleExitSearch]
  )
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    layoutHeightRef.current = e.nativeEvent.layout.height
  }, [])

  const handleAddMusic = useCallback((info: SelectInfo) => {
    if (info.selectedList.length) {
      listMusicMultiAddRef.current?.show({
        selectedList: info.selectedList,
        listId: info.listId,
        isMove: false,
      })
    } else {
      listMusicAddRef.current?.show({
        musicInfo: info.musicInfo,
        listId: info.listId,
        isMove: false,
      })
    }
  }, [])
  const handleMoveMusic = useCallback((info: SelectInfo) => {
    if (info.selectedList.length) {
      listMusicMultiAddRef.current?.show({
        selectedList: info.selectedList,
        listId: info.listId,
        isMove: true,
      })
    } else {
      listMusicAddRef.current?.show({
        musicInfo: info.musicInfo,
        listId: info.listId,
        isMove: true,
      })
    }
  }, [])
  const handleEditMetadata = useCallback((info: SelectInfo) => {
    if (info.musicInfo.source != 'local') return
    selectedInfoRef.current = info
    metadataEditTypeRef.current?.show(info.musicInfo.meta.filePath)
  }, [])
  const handleUpdateMetadata = useCallback<MetadataEditProps['onUpdate']>((info) => {
    if (!selectedInfoRef.current || selectedInfoRef.current.musicInfo.source != 'local') return
    handleUpdateMusicInfo(selectedInfoRef.current.listId, selectedInfoRef.current.musicInfo, info)
  }, [])

  const [syncing, setSyncing] = useState(false)
  const handleSync = useCallback(async () => {
    if (!currentListId || !isCollected) return
    const list = listState.allList.find((l) => l.id === currentListId)
    if (!list || !list.source || !list.sourceListId) return
    if (syncing) return
    setSyncing(true)
    try {
      await syncSourceList(list as LX.List.UserListInfo)
      toast(t('list_sync'))
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err)
      toast(message || '更新失败')
    } finally {
      setSyncing(false)
    }
  }, [currentListId, isCollected, syncing])

  const currentList = useMemo(() => {
    return listState.allList.find((l) => l.id === currentListId)
  }, [currentListId])

  const [collectedCover, setCollectedCover] = useState('')
  const [collectedDesc, setCollectedDesc] = useState('')
  /** 收藏歌单的本地副本（详情页本地数据模式的数据源），本地库变更时由订阅实时刷新 */
  const [collectedMusics, setCollectedMusics] = useState<LX.Music.MusicInfoOnline[]>([])

  useEffect(() => {
    if (!isCollected || !currentList) return
    console.log(
      `[歌单加载] MusicList collected playlist start`,
      JSON.stringify({
        id: currentList.id,
        name: currentList.name,
        source: currentList.source,
        sourceListId: currentList.sourceListId,
        origin: currentList.origin,
      })
    )
    let cancelled = false
    const applyMusics = (musics: LX.Music.MusicInfo[]) => {
      const cover = musics.length > 0 ? musics[0].meta?.picUrl || '' : ''
      setCollectedCover(cover)
      setCollectedMusics(musics as LX.Music.MusicInfoOnline[])
      songlistState.listDetailInfo.list = musics as LX.Music.MusicInfoOnline[]
      songlistState.listDetailInfo.id = currentList.id
      songlistState.listDetailInfo.source = currentList.source ?? 'kw'
      songlistState.listDetailInfo.total = musics.length
      return cover
    }

    void (async () => {
      let musics = await getListMusics(currentList.id)
      if (cancelled) return
      applyMusics(musics)
      // 诊断：本地副本实际内容（含用户手动添加的歌）。若这里数量不含新加的歌，说明加歌没写进本地库
      logListHead('local copy loaded', musics, `listId=${currentList.id}`)

      const cover = musics.length > 0 ? musics[0].meta?.picUrl || '' : ''
      let apiDesc = ''
      let apiCover = cover
      if (currentList.source && currentList.sourceListId) {
        try {
          const detailId = getSourceListIdentity(currentList.source, currentList.sourceListId)
          if (detailId) {
            const detail = await getListDetail(detailId, currentList.source, 1)
            apiDesc = detail.info?.desc || ''
            apiCover = detail.info?.img || cover
          }
        } catch (e) {
          console.log('[歌单加载] getListDetail failed, using fallback', e instanceof Error ? e.message : e)
        }
      }

      if (cancelled) return
      if (apiCover !== cover) setCollectedCover(apiCover)
      if (apiDesc) setCollectedDesc(apiDesc)

      songlistState.listDetailInfo.info = {
        name: currentList.name,
        img: apiCover,
        desc: apiDesc,
      }
    })()
    return () => {
      cancelled = true
      songlistState.listDetailInfo.list = []
      songlistState.listDetailInfo.id = ''
      songlistState.listDetailInfo.total = 0
      songlistState.listDetailInfo.info = {}
      setCollectedMusics([])
    }
  }, [isCollected, currentList])

  // 收藏歌单本地副本变更（手动加歌 / 删除等）→ 实时刷新本地副本，与上游「本地标签加歌立刻可见」机制一致。
  // 详情槽位（songlistState.listDetailInfo）只在本歌单视图打开中才同步，避免污染其他页面正在使用的共享槽位。
  useEffect(() => {
    if (!isCollected || !currentList) return
    let cancelled = false
    const handleChange = (ids: string[]) => {
      if (!ids.includes(currentList.id)) return
      void getListMusics(currentList.id).then((list) => {
        // 防止快速切换歌单时，过期回调把旧歌单的数据写进新歌单的视图
        if (cancelled) return
        const castedList = list as LX.Music.MusicInfoOnline[]
        // 诊断：本地库变更事件到达（手动加歌/删除后必触发）。若此行不出现，加歌没有走本地写入
        logListHead(
          'local copy event updated',
          castedList,
          `listId=${currentList.id} detailSlot=${songlistState.listDetailInfo.id}`
        )
        setCollectedMusics(castedList)
        if (songlistState.listDetailInfo.id === currentList.id) {
          songlistState.listDetailInfo.list = castedList
          songlistState.listDetailInfo.total = castedList.length
        }
      })
    }
    global.app_event.on('myListMusicUpdate', handleChange)
    return () => {
      cancelled = true
      global.app_event.off('myListMusicUpdate', handleChange)
    }
  }, [isCollected, currentList])

  const isOldMyListUI = useSettingValue('list.isOldMyListUI')
  const songlistDetailInfo = useMemo<ListInfoItem | null>(() => {
    if (isOldMyListUI) return null
    if (!isCollected || !currentList || !currentList.source || !currentList.sourceListId) return null
    const detailId = getSourceListIdentity(currentList.source, currentList.sourceListId)
    if (!detailId) return null
    return {
      id: detailId,
      source: currentList.source,
      name: currentList.name,
      author: '',
      img: collectedCover || undefined,
      desc: collectedDesc || undefined,
    }
  }, [isCollected, currentList, collectedCover, collectedDesc, isOldMyListUI])

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {songlistDetailInfo ? (
        <SonglistDetail
          info={songlistDetailInfo}
          onBack={onBack}
          initialScrollToInfo={null}
          useLocalData
          localMusics={collectedMusics}
        />
      ) : (<>
          <View style={{ zIndex: 2 }}>
            <ActiveList
              ref={activeListRef}
              onShowSearchBar={handleShowSearch}
              onScrollToTop={hancelScrollToTop}
              showCover={showCover}
              onToggleView={handleToggleView}
              onBack={onBack}
            />
            <MultipleModeBar
              ref={multipleModeBarRef}
              onSwitchMode={hancelSwitchSelectMode}
              onSelectAll={(isAll) => listRef.current?.selectAll(isAll)}
              onExitSelectMode={hancelExitSelect}
              onDownload={handleBatchDownload}
            />
            <ListSearchBar
              ref={listSearchBarRef}
              onSearch={(keyword) =>
                listMusicSearchRef.current?.search(keyword, layoutHeightRef.current)
              }
              onExitSearch={handleExitSearch}
            />
          </View>
          <View style={{ flex: 1 }} onLayout={onLayout}>
            <List
              ref={listRef}
              onShowMenu={showMenu}
              onMuiltSelectMode={hancelMultiSelect}
              onSelectAll={(isAll) => multipleModeBarRef.current?.setIsSelectAll(isAll)}
              showCover={showCover}
            />
            <ListMusicSearch ref={listMusicSearchRef} onScrollToInfo={handleScrollToInfo} />
          </View>
          <ListMusicAdd ref={listMusicAddRef} onAdded={hancelExitSelect} />
          <ListMusicMultiAdd ref={listMusicMultiAddRef} onAdded={hancelExitSelect} />
          <MusicPositionModal
            ref={musicPositionModalRef}
            onUpdatePosition={(info, postion) => {
              handleUpdateMusicPosition(
                postion,
                info.listId,
                info.musicInfo,
                info.selectedList,
                hancelExitSelect
              )
            }}
          />
          {settingState.setting['download.enable'] && (
            <MusicDownloadModal ref={musicDownloadModalRef} onDownloadInfo={(info) => {}} />
          )}
          <BatchDownloadModal ref={batchDownloadModalRef} onConfirm={hancelExitSelect} />
          <ListMenu
            ref={listMenuRef}
            onPlay={(info) => {
              handlePlay(info.listId, info.index)
            }}
            onPlayLater={(info) => {
              hancelExitSelect()
              handlePlayLater(info.listId, info.musicInfo, info.selectedList, hancelExitSelect)
            }}
            onRemove={(info) => {
              hancelExitSelect()
              handleRemove(info.listId, info.musicInfo, info.selectedList, hancelExitSelect)
            }}
            onDislikeMusic={(info) => {
              void handleDislikeMusic(info.musicInfo)
            }}
            onCopyName={(info) => {
              handleShare(info.musicInfo)
            }}
            onDownload={(info) => {
              if (isWebDAVMusicInfo(info.musicInfo)) {
                toast('正在下载...', 'short')
                void handleWebDAVDownload(info.musicInfo as unknown as LX.WebDAV.MusicInfo)
                  .then((newPicUrl) => {
                    if (newPicUrl) toast('下载完成', 'short')
                  })
                  .catch(() => {
                    toast('下载失败', 'short')
                  })
                return
              }
              musicDownloadModalRef?.current?.show(info.musicInfo)
            }}
            onMusicSourceDetail={(info) => {
              void handleShowMusicSourceDetail(info.musicInfo)
            }}
            onAdd={handleAddMusic}
            onMove={handleMoveMusic}
            onEditMetadata={handleEditMetadata}
            onChangePosition={(info) => musicPositionModalRef.current?.show(info)}
            onToggleSource={(info) => musicToggleModalRef.current?.show(info)}
            onArtistDetail={handleShowArtist}
            onAlbumDetail={handleShowAlbum}
            onSimilarSongs={(info) => {
              similarSongsModalRef.current?.show(info.musicInfo)
            }}
            onPlayMv={handlePlayMv}
            onClearCache={(info) => {
              void handleClearMusicCache(info.musicInfo)
            }}
          />
          <MetadataEditModal ref={metadataEditTypeRef} onUpdate={handleUpdateMetadata} />
          <MusicToggleModal ref={musicToggleModalRef} />
          <SimilarSongsModal ref={similarSongsModalRef} />
        </>)}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
})
