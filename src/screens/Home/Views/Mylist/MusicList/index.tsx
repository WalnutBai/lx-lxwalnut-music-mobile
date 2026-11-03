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
import { LayoutChangeEvent, PanResponder, View } from 'react-native'
import ActiveList, { type ActiveListType } from './ActiveList'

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
import { openMvFromMusicInfo } from '@/core/mv'
import commonState from '@/store/common/state'
import SimilarSongsModal, { type SimilarSongsModalType } from '@/components/SimilarSongsModal'
import syncSourceList from '@/core/syncSourceList'

import { getListMusics } from '@/core/list'
import { useStatusbarHeight } from '@/store/common/hook'
import { recSongsCache } from '@/core/recPlaylist'
import { useI18n } from '@/lang'
import SonglistDetail from '@/screens/SonglistDetail'
import { type ListInfoItem } from '@/store/songlist/state'

export interface MusicListProps {
  onBack?: () => void
  /**
   * 「我的」页内嵌用法（整页覆盖，没有共用顶栏）需要自己让出状态栏高度。
   * 2026-11-03 用户截图反馈「每日推荐进去没有返回按钮」——
   * 其实返回条在，只是被状态栏压住了（它是本页第一行，y=0）。
   * 独立页由共用顶栏留白，不传这个 prop，渲染与之前一致。
   */
  insetTop?: boolean
}

export default ({ onBack, insetTop }: MusicListProps) => {
  console.log(`[MusicList] 渲染 | onBack 已传入: ${typeof onBack === 'function'}`)
  const statusBarHeight = useStatusbarHeight()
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
    void openMvFromMusicInfo(info.musicInfo)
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
    const found = listState.allList.find((l) => l.id === currentListId)
    if (found) return found
    /*
      ⚠️ 2026-11-03 修「点本地歌单却显示旧界面『播放列表』」：
      试听列表（`LIST_IDS.TEMP` / 动态 temp id）**不在 `allList` 里**，原来它因 `!currentList`
      直接掉进「自绘顶栏 + 平铺行」的旧分支。这里补一条同形记录，让它与其它本地列表
      一样走 `SonglistDetail`（新样式：圆返回键 / 信息卡 / 控制卡 / 卡片行）。
    */
    if (!currentListId) return undefined
    return {
      id: currentListId,
      name: listState.tempList?.name || t('list_name_temp'),
      origin: 'created',
    } as unknown as (typeof listState.allList)[number]
  }, [currentListId, t])

  const [collectedCover, setCollectedCover] = useState('')
  const [collectedDesc, setCollectedDesc] = useState('')
  const [collectedMusics, setCollectedMusics] = useState<LX.Music.MusicInfoOnline[]>([])

  useEffect(() => {
    if (!currentList) return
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
          console.log(
            '[歌单加载] getListDetail failed, using fallback',
            e instanceof Error ? e.message : e
          )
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

  useEffect(() => {
    if (!currentList) return
    let cancelled = false
    const handleChange = (ids: string[]) => {
      if (!ids.includes(currentList.id)) return
      void getListMusics(currentList.id).then((list) => {
        if (cancelled) return
        const castedList = list as LX.Music.MusicInfoOnline[]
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

  const songlistDetailInfo = useMemo<ListInfoItem | null>(() => {
    if (!currentList) return null
    if (isCollected && currentList.source && currentList.sourceListId) {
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
    }
    return {
      id: currentList.id,
      source: 'local' as LX.OnlineSource,
      name: currentList.name,
      author: '',
      img: collectedCover || undefined,
      desc: collectedDesc || undefined,
    }
  }, [isCollected, currentList, collectedCover, collectedDesc])

  return (
    <View style={styles.container} {...panResponder.panHandlers}>
      {songlistDetailInfo ? (
        <SonglistDetail
          info={songlistDetailInfo}
          onBack={onBack}
          initialScrollToInfo={null}
          useLocalData
          /*
            2026-11-03：临时歌单（每日推荐 / 猜你喜欢 / 云盘）优先用**内存里那份完整歌曲**。
            它们的歌是运行时拉来的，写库后回读只稳定拿到 1 首（用户反复反馈"永远只有 1 首"），
            内存缓存（`core/recPlaylist.ts` 的 `recSongsCache`）里是 QQ 一次返回的全部 30 首。
            用户自建 / 收藏歌单在缓存里没有 id，照旧走 `collectedMusics`，行为不变。
          */
          localMusics={recSongsCache.get(currentListId) ?? collectedMusics}
          /*
            `fullscreen` 决定「自带返回键 + 状态栏留白」：
            · 「我的」页内嵌（`insetTop`）—— 外面没有共用顶栏，必须自带，否则没有返回按钮
              且头部会顶到状态栏（用户 2026-11-03 截图）；
            · 独立页 —— 由共用顶栏导航，保持 false（那条顶栏含「搜索歌单内的歌曲」，
              让它让开会把搜索一起弄没）。
          */
          fullscreen={Boolean(insetTop)}
        />
      ) : (
        <>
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
        </>
      )}
    </View>
  )
}

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
})
