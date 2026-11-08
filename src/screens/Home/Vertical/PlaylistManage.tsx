import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  Dimensions,
  Modal,
  PanResponder,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useMyList } from '@/store/list/hook'
import { getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { LIST_IDS } from '@/config/constant'
import { getUserListOrigin, type MyListCategory } from '@/screens/Home/Views/Mylist/listCategory'
import MyListTools, { type MyListToolsType } from '@/screens/Home/Views/Mylist/MyList'
import Menu, { type Menus, type MenuType, type Position } from '@/components/common/Menu'
import { createStyle, toast } from '@/utils/tools'
import Input from '@/components/common/Input'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import {
  subscribePlaylist as kgCreatePlaylist,
  unsubscribePlaylist as kgDeletePlaylist,
  getUserPlaylists as kgGetUserPlaylists,
} from '@/utils/musicSdk/kg/utils/api'
import {
  addWySubscribedPlaylist,
  setTxSubscribedPlaylists,
  setKgSubscribedPlaylists,
} from '@/store/user/action'
import settingState from '@/store/setting/state'
import { scaleSizeH } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import {
  MY_PAGE_SOURCES,
  type MyPageSource,
  type OnlinePlaylistInfo,
  type PlatformUserData,
} from './platformUserData'
import {
  useWySubscribedAlbums,
  useTxSubscribedAlbums,
  useWyFollowedArtists,
} from '@/store/user/hook'
import { useSubscribedAlbumRows, SubscribedAlbumRow } from '@/screens/Home/Views/SubscribedAlbums'
import {
  useTxSubscribedAlbumRows,
  TxSubscribedAlbumRow,
} from '@/screens/Home/Views/TxSubscribedAlbums'
import { useFollowedArtistRows, FollowedArtistRow } from '@/screens/Home/Views/FollowedArtists'

export type ListRow = {
  id: string
  name: string
  covers: string[]
  cover: string
  total: number
  origin: MyListCategory
  listInfo: LX.List.MyListInfo | null
  userIndex: number
  onlineInfo: OnlinePlaylistInfo | null
}

export type ManageTab = MyListCategory | 'albums' | 'artists'

const ROW_CARD_HEIGHT = scaleSizeH(90) - 8
export const ROW_STEP = ROW_CARD_HEIGHT + 8
const LONG_PRESS_MS = 350
const DRAG_CANCEL_THRESHOLD = 6

const infoCache = new Map<string, { covers: string[]; total: number }>()

const isSameInfo = (
  a: { covers: string[]; total: number },
  b: { covers: string[]; total: number }
) =>
  a.total === b.total &&
  a.covers.length === b.covers.length &&
  a.covers.every((url, index) => url === b.covers[index])

const PlaylistRowMoreBtn = memo(
  ({
    item,
    onShowMenu,
  }: {
    item: ListRow
    onShowMenu: (item: ListRow, position: Position) => void
  }) => {
    const theme = useTheme()
    const btnRef = useRef<TouchableOpacity>(null)

    /**
     * 打开行菜单。
     *
     * ⚠️ 2026-11-05 修「更多按钮点了没反应」：
     * 原来只调 `measure()`。新架构（Fabric）下 `TouchableOpacity` 实例的 `measure`
     * 回调可能不触发 → `onShowMenu` 永远不被调用 → 菜单打不开（`⋮` 看着能点）。
     * 现在换成 `measureInWindow`（回调参数就是屏幕坐标，正好是菜单需要的那套），
     * 并保留 `measure` 兜底；两个都没回调时用按钮附近的固定点，至少让菜单能弹出来。
     */
    const handleShow = () => {
      const node = btnRef.current as any
      if (!node) {
        if (__DEV__) console.log('[UI][playlist_row_more] no_node, ignored')
        return
      }
      let called = false
      const apply = (x: number, y: number, w: number, h: number) => {
        if (called) return
        called = true
        if (__DEV__) {
          console.log(`[UI][playlist_row_more] position x=${x} y=${y} w=${w} h=${h} item=${item.id}`)
        }
        onShowMenu(item, {
          x: Math.ceil(x),
          y: Math.ceil(y),
          w: Math.ceil(w),
          h: Math.ceil(h),
        })
      }

      if (typeof node.measureInWindow === 'function') {
        node.measureInWindow(apply)
      }
      // 兜底 1：老 API（页面坐标在 5、6 位）
      if (typeof node.measure === 'function') {
        node.measure((_fx: number, _fy: number, w: number, h: number, px: number, py: number) =>
          apply(px, py, w, h)
        )
      }
      // 兜底 2：两个都不回调（Fabric 下偶发）→ 退一个合理位置，至少能弹菜单
      setTimeout(() => {
        if (called) return
        if (__DEV__) console.log('[UI][playlist_row_more] measure_no_callback, use fallback position')
        const { width, height } = Dimensions.get('window')
        apply(width - 80, height * 0.5, 24, 24)
      }, 60)
    }

    return (
      <TouchableOpacity
        ref={btnRef}
        style={styles.playlistMenuBtn}
        activeOpacity={0.72}
        onPress={handleShow}
      >
        <Icon name="dots-vertical" size={12} color={theme['c-font-label']} />
      </TouchableOpacity>
    )
  }
)

interface PlaylistManageArgs {
  source: MyPageSource
  platformData: PlatformUserData
  onOpenPlaylist: (listId: string) => void
  onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
}

export const usePlaylistManage = ({
  source,
  platformData,
  onOpenPlaylist,
  onOpenOnlinePlaylist,
}: PlaylistManageArgs) => {
  const [tab, setTab] = useState<ManageTab>('created')
  const allList = useMyList()
  const [infoMap, setInfoMap] = useState<Map<string, { covers: string[]; total: number }>>(
    () => new Map(infoCache)
  )
  const toolsRef = useRef<MyListToolsType>(null)
  const platformTitle = MY_PAGE_SOURCES.find((item) => item.id === source)?.title ?? ''

  const wyAlbums = useWySubscribedAlbums()
  const txAlbums = useTxSubscribedAlbums()
  const wyArtists = useWyFollowedArtists()

  const tabs = useMemo<ManageTab[]>(() => {
    if (source === 'wy') return ['created', 'collected', 'albums', 'artists']
    if (source === 'tx') return ['created', 'collected', 'albums']
    return ['created', 'collected']
  }, [source])

  useEffect(() => {
    setTab((prev) => (tabs.includes(prev) ? prev : 'created'))
  }, [tabs])

  const userLists = useMemo(
    () => allList.filter((list) => list.id !== LIST_IDS.DEFAULT && list.id !== LIST_IDS.LOVE),
    [allList]
  )
  const listsByOrigin = useMemo(() => {
    const result: Record<MyListCategory, typeof userLists> = { created: [], collected: [] }
    for (const list of userLists) result[getUserListOrigin(list)].push(list)
    return result
  }, [userLists])

  const refreshInfo = useCallback(async () => {
    if (source !== 'local') return
    const entries = await Promise.all(
      userLists.map(async (list) => {
        try {
          const musics = await getListMusics(list.id)
          const firstPic = musics[0]?.meta?.picUrl
          const covers =
            typeof firstPic === 'string' && firstPic.length > 0 ? [firstPic] : ([] as string[])
          return [list.id, { covers, total: musics.length }] as const
        } catch {
          return [list.id, { covers: [] as string[], total: 0 }] as const
        }
      })
    )
    const next = new Map(entries)
    let same = infoCache.size === next.size
    if (same) {
      for (const [id, info] of next) {
        const old = infoCache.get(id)
        if (!old || !isSameInfo(old, info)) {
          same = false
          break
        }
      }
    }
    if (same) return
    infoCache.clear()
    for (const [id, info] of next) infoCache.set(id, info)
    setInfoMap(next)
  }, [userLists, source])

  useEffect(() => {
    void refreshInfo()
  }, [refreshInfo])

  useEffect(() => {
    const refresh = () => void refreshInfo()
    global.app_event.on('myListMusicUpdate', refresh)
    return () => {
      global.app_event.off('myListMusicUpdate', refresh)
    }
  }, [refreshInfo])

  const rows = useMemo<ListRow[]>(() => {
    if (tab === 'albums' || tab === 'artists') return []
    if (source !== 'local') {
      const list = tab === 'created' ? platformData.created : platformData.collected
      return list.map((p) => ({
        id: p.id,
        name: p.name,
        covers: [],
        cover: p.cover,
        total: p.songCount,
        origin: tab,
        listInfo: null,
        userIndex: -1,
        onlineInfo: p.info,
      }))
    }
    return listsByOrigin[tab].map((list) => ({
      id: list.id,
      name: list.name,
      origin: getUserListOrigin(list),
      covers: infoMap.get(list.id)?.covers ?? [],
      cover: '',
      total: infoMap.get(list.id)?.total ?? 0,
      listInfo: list,
      userIndex: userLists.findIndex((l) => l.id === list.id),
      onlineInfo: null,
    }))
  }, [source, tab, platformData, listsByOrigin, infoMap, userLists])

  const createdCount =
    source === 'local' ? listsByOrigin.created.length : platformData.created.length
  const collectedCount =
    source === 'local' ? listsByOrigin.collected.length : platformData.collected.length
  const albumsCount = source === 'wy' ? wyAlbums.length : source === 'tx' ? txAlbums.length : 0
  const artistsCount = source === 'wy' ? wyArtists.length : 0

  const tabCount = useCallback(
    (key: ManageTab) =>
      key === 'created'
        ? createdCount
        : key === 'collected'
          ? collectedCount
          : key === 'albums'
            ? albumsCount
            : artistsCount,
    [createdCount, collectedCount, albumsCount, artistsCount]
  )

  const t = useI18n()
  const tabLabel = useCallback(
    (key: ManageTab) =>
      key === 'created'
        ? t('my_page_tab_created')
        : key === 'collected'
          ? t('my_page_tab_collected')
          : key === 'albums'
            ? t('collect_album')
            : t('collect_artist'),
    [t]
  )

  const [onlineMenu, setOnlineMenu] = useState<{ item: ListRow; pos: Position } | null>(null)
  const [nameDialog, setNameDialog] = useState<{
    mode: 'create' | 'rename'
    item?: ListRow
  } | null>(null)
  const [nameText, setNameText] = useState('')

  const getCookie = useCallback(() => {
    if (source === 'wy') return settingState.setting['common.wy_cookie']
    if (source === 'tx') return settingState.setting['common.tx_cookie']
    if (source === 'kg') return settingState.setting['common.kg_cookie']
    return ''
  }, [source])

  const runOnlineAction = useCallback(
    async (action: 'create' | 'rename' | 'delete' | 'unfav', item?: ListRow, rawName?: string) => {
      if (source === 'local') return
      const cookie = getCookie()
      if (!cookie) {
        toast(t('platform_login_first'))
        return
      }
      const name = (rawName ?? '').trim()
      const info = item?.onlineInfo
      try {
        if (action === 'create') {
          if (!name) return
          if (source === 'wy') {
            const created = await wyApi.createPlaylist(name)
            if (created?.id) {
              addWySubscribedPlaylist({
                id: created.id,
                userId: created.userId,
                name: created.name,
                coverImgUrl: created.coverImgUrl,
                trackCount: created.trackCount,
              })
            }
          } else if (source === 'tx') {
            const result = await txUserApi.createPlaylist(name)
            if (result?.success === false) throw new Error(t('create_failed'))
            const playlists = await txUserApi.getUserPlaylists()
            setTxSubscribedPlaylists(
              playlists.map((p: any) => ({
                id: `tx__${p.id}`,
                name: p.name,
                cover: p.cover,
                songCount: p.songCount,
                creator: { nickname: t('tx_music_name') },
                dirid: p.dirid,
                tid: p.tid,
                desc: p.desc,
                isFavorites: p.isFavorites,
                isCollected: p.isCollected,
              }))
            )
          } else {
            const userid = Number(/(?:^|;\s*)(?:userid|KugooID)=([^;]+)/.exec(cookie)?.[1] ?? 0)
            if (!userid) throw new Error(t('kg_cookie_missing_userid'))
            const result = await kgCreatePlaylist(cookie, {
              name,
              list_create_userid: userid,
              list_create_listid: Date.now(),
              type: 0,
            })
            if (!result.success) throw new Error(result.message)
            const kgResult = await kgGetUserPlaylists(cookie)
            if (kgResult.success && kgResult.data) {
              setKgSubscribedPlaylists(
                [...(kgResult.data.createdList ?? []), ...(kgResult.data.collectedList ?? [])].map(
                  (p: any) => ({
                    id: p.id || `kg_${p.listid}`,
                    listid: p.listid,
                    name: p.name,
                    cover: p.cover,
                    songCount: p.songCount,
                    desc: p.desc,
                    isCollected: p.isCollected || false,
                  })
                )
              )
            }
          }
          toast(t('playlist_created'))
          return
        }

        if (!info) return
        const numericId = (value?: string | number) =>
          Number(String(value ?? '').replace(/^[a-z]+__/, ''))
        if (action === 'rename') {
          if (source !== 'wy') {
            toast(t('platform_rename_unsupported'))
            return
          }
          if (!name) return
          await wyApi.updatePlaylist(numericId(info.id), name)
          toast(t('playlist_renamed'))
        } else if (action === 'delete') {
          if (source === 'wy') await wyApi.deletePlaylist(numericId(info.id))
          else if (source === 'tx') {
            const dirid = Number(info.dirid)
            if (!Number.isFinite(dirid) || dirid <= 0) throw new Error(t('missing_dirid'))
            await txUserApi.deletePlaylist(dirid)
          } else await kgDeletePlaylist(cookie, Number(info.listid))
          toast(t('playlist_deleted'))
        } else {
          if (source === 'wy') await wyApi.subPlaylist(numericId(info.id), false)
          else if (source === 'tx') await txUserApi.favPlaylist(numericId(info.id), false)
          else await kgDeletePlaylist(cookie, Number(info.listid))
          toast(t('music_uncollect_success'))
        }
      } catch (err: any) {
        toast(t('op_failed_colon', { message: err?.message ?? err }))
      }
    },
    [source, getCookie]
  )

  const handleCreate = useCallback(() => {
    if (source !== 'local') {
      setNameText('')
      setNameDialog({ mode: 'create' })
      return
    }
    toolsRef.current?.showCreate(listState.userList.length)
  }, [source])

  const handleShowMenu = useCallback((item: ListRow, position: Position) => {
    if (item.listInfo) {
      toolsRef.current?.showMenu({ listInfo: item.listInfo, index: item.userIndex }, position)
      return
    }
    setOnlineMenu({ item, pos: position })
  }, [])

  const closeOnlineMenu = useCallback(() => setOnlineMenu(null), [])
  const closeNameDialog = useCallback(() => setNameDialog(null), [])
  const openRenameDialog = useCallback((item: ListRow) => {
    setNameText(item.name)
    setNameDialog({ mode: 'rename', item })
  }, [])

  return {
    tab,
    setTab,
    tabs,
    tabCount,
    tabLabel,
    rows,
    handleCreate,
    handleShowMenu,
    toolsRef,
    platformTitle,
    source,
    refresh: refreshInfo,
    onOpenPlaylist,
    onOpenOnlinePlaylist,
    albumView: (source === 'wy' ? 'wy' : source === 'tx' ? 'tx' : null) as 'wy' | 'tx' | null,
    artistView: (source === 'wy' ? 'wy' : null) as 'wy' | null,
    canCreate: tab === 'created',
    onlineMenu,
    closeOnlineMenu,
    nameDialog,
    nameText,
    setNameText,
    closeNameDialog,
    openRenameDialog,
    runOnlineAction,
  }
}

type PlaylistManageState = ReturnType<typeof usePlaylistManage>

export const PlaylistTabs = memo(
  ({ state, onOpenMylist }: { state: PlaylistManageState; onOpenMylist?: () => void }) => {
    const theme = useTheme()
    const surface = useSurface()
    const t = useI18n()
    const { tabs, tab, setTab, tabCount, tabLabel, canCreate, handleCreate } = state

    return (
      <View style={styles.playlistTabs}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.playlistTabText}
          contentContainerStyle={styles.playlistTabContent}
        >
          {tabs.map((key, index) => {
            const selected = tab === key
            return (
              <TouchableOpacity
                key={key}
                style={[
                  styles.playlistTabBtn,
                  index > 0 && styles.tabGap,
              {
                backgroundColor: selected
                  ? theme['c-primary-light-700-alpha-600']
                  : surface.elevated,
              },
                ]}
                activeOpacity={0.72}
                onPress={() => setTab(key)}
                accessibilityState={{ selected }}
              >
                <Text
                  size={12}
                  style={selected ? styles.playlistTabLabelSelected : null}
                  color={selected ? theme['c-primary'] : theme['c-font-label']}
                >
                  {`${tabLabel(key)} ${tabCount(key)}`}
                </Text>
              </TouchableOpacity>
            )
          })}
        </ScrollView>
        <View style={styles.playlistActions}>
          {canCreate ? (
            <TouchableOpacity
              style={[
                styles.createChip,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
              activeOpacity={0.7}
              onPress={handleCreate}
              accessibilityRole="button"
            >
              <Icon name="add_folder" size={15} color={theme['c-primary']} />
              <Text size={12} color={theme['c-primary']} style={styles.createChipText}>
                {t('playlist_create_action')}
              </Text>
            </TouchableOpacity>
          ) : null}
          {state.source === 'local' && onOpenMylist ? (
            <TouchableOpacity
              style={[
                styles.openMylistBtn,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
              activeOpacity={0.7}
              onPress={onOpenMylist}
              accessibilityRole="button"
              accessibilityLabel={t('a11y_open_all_playlists')}
            >
              <SvgIcon name="music-list" size={15} color={theme['c-primary']} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    )
  }
)

export const PlaylistRowItem = memo(
  ({
    item,
    onOpenPlaylist,
    onOpenOnlinePlaylist,
    platformTitle,
    onShowMenu,
    rowIndex = -1,
    dragSource = false,
    translateY,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
  }: {
    item: ListRow
    onOpenPlaylist: (listId: string) => void
    onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
    platformTitle: string
    onShowMenu: (item: ListRow, position: Position) => void
    rowIndex?: number
    dragSource?: boolean
    translateY?: Animated.Value
    onDragStart?: (index: number) => void
    onDragMove?: (dy: number) => void
    onDragEnd?: () => void
    onDragCancel?: () => void
  }) => {
    const theme = useTheme()
    
    const surface = useSurface()
    const t = useI18n()

    const draggable = rowIndex >= 0 && Boolean(onDragStart)
    const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const activatedRef = useRef(false)
    const clearLongPressTimer = () => {
      if (longPressTimer.current != null) {
        clearTimeout(longPressTimer.current)
        longPressTimer.current = null
      }
    }
    useEffect(() => clearLongPressTimer, [])
    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => draggable,
          onStartShouldSetPanResponderCapture: () => draggable,
          onPanResponderTerminationRequest: () => !activatedRef.current,
          onPanResponderGrant: () => {
            activatedRef.current = false
            clearLongPressTimer()
            longPressTimer.current = setTimeout(() => {
              longPressTimer.current = null
              activatedRef.current = true
              onDragStart?.(rowIndex)
            }, LONG_PRESS_MS)
          },
          onPanResponderMove: (_e, gs) => {
            if (!activatedRef.current) {
              if (
                Math.abs(gs.dy) > DRAG_CANCEL_THRESHOLD ||
                Math.abs(gs.dx) > DRAG_CANCEL_THRESHOLD
              ) {
                clearLongPressTimer()
              }
              return
            }
            onDragMove?.(gs.dy)
          },
          onPanResponderRelease: () => {
            clearLongPressTimer()
            if (!activatedRef.current) return
            activatedRef.current = false
            onDragEnd?.()
          },
          onPanResponderTerminate: () => {
            clearLongPressTimer()
            if (!activatedRef.current) return
            activatedRef.current = false
            onDragCancel?.()
          },
        }),
      [draggable, rowIndex, onDragStart, onDragMove, onDragEnd, onDragCancel]
    )

    const renderCover = (covers: string[]) => {
      if (covers.length > 0) return <Image url={covers[0]} style={styles.playlistCover} />
      return (
        <View
          style={[
            styles.playlistCover,
            { backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        />
      )
    }

    const isOnline = item.onlineInfo != null
    const isFixedList = item.id === LIST_IDS.DEFAULT || item.id === LIST_IDS.LOVE
    return (
      <Animated.View
        style={[
          styles.playlistCard,
          {
            height: ROW_CARD_HEIGHT,
            
            backgroundColor: surface.surface,
            borderColor: surface.border,
          },
          translateY ? { transform: [{ translateY }] } : null,
          dragSource
            ? {
                shadowColor: '#000',
                shadowOffset: { width: 0, height: 2 },
                shadowRadius: 4,
                shadowOpacity: 0.25,
                elevation: 8,
              }
            : null,
        ]}
      >
        <TouchableOpacity
          style={styles.playlistMainButton}
          activeOpacity={0.78}
          onPress={() =>
            isOnline
              ? onOpenOnlinePlaylist(item.onlineInfo as OnlinePlaylistInfo)
              : onOpenPlaylist(item.id)
          }
        >
          {isOnline
            ? item.cover
              ? <Image url={item.cover} style={styles.playlistCover} />
              : <View
                  style={[
                    styles.playlistCover,
                    { backgroundColor: theme['c-primary-light-700-alpha-500'] },
                  ]}
                />
            : renderCover(item.covers)}
          <View style={styles.playlistInfo}>
            <Text size={15} numberOfLines={1} style={styles.playlistTitle} color={theme['c-font']}>
              {item.name}
            </Text>
            <Text size={12} numberOfLines={1} color={theme['c-font-label']}>
              {t('my_page_count_songs', { num: item.total })}
            </Text>
          </View>
        </TouchableOpacity>
        {!isOnline && !isFixedList ? (
          <View
            style={styles.playlistDragHandle}
            {...(draggable ? panResponder.panHandlers : { pointerEvents: 'none' })}
          >
            <SvgIcon name="drag-handle" size={21} color={theme['c-font-label']} />
          </View>
        ) : null}
        <PlaylistRowMoreBtn item={item} onShowMenu={onShowMenu} />
      </Animated.View>
    )
  }
)

export const PlaylistTools = memo(
  ({
    toolsRef,
    onJumpToList,
  }: {
    toolsRef: PlaylistManageState['toolsRef']
    onJumpToList?: () => void
  }) => {
    return <MyListTools showList={false} ref={toolsRef} onJumpToList={onJumpToList} />
  }
)

export type MineListRow =
  | { kind: 'playlist'; key: string; row: ListRow }
  | { kind: 'album'; key: string; source: 'wy' | 'tx'; item: unknown }
  | { kind: 'artist'; key: string; artist: unknown }

export const useMineListRows = (
  manage: PlaylistManageState
): { rows: MineListRow[]; refresh: () => void } => {
  const wyAlbums = useSubscribedAlbumRows()
  const txAlbums = useTxSubscribedAlbumRows()
  const wyArtists = useFollowedArtistRows()

  const refresh = useCallback(() => {
    if (manage.tab === 'albums') {
      if (manage.source === 'wy') wyAlbums.onRefresh()
      else if (manage.source === 'tx') txAlbums.onRefresh()
      return
    }
    if (manage.tab === 'artists') {
      wyArtists.onRefresh()
      return
    }
    manage.refresh()
  }, [
    manage.tab,
    manage.source,
    manage.refresh,
    wyAlbums.onRefresh,
    txAlbums.onRefresh,
    wyArtists.onRefresh,
  ])

  const rows = useMemo(() => {
    if (manage.tab === 'created' || manage.tab === 'collected') {
      return manage.rows.map((row) => ({ kind: 'playlist' as const, key: row.id, row }))
    }
    if (manage.tab === 'albums') {
      if (manage.source === 'wy') {
        if (!wyAlbums.enabled) return []
        return wyAlbums.albums.map((item: any) => ({
          kind: 'album' as const,
          key: 'alb_wy_' + String(item.id),
          source: 'wy' as const,
          item,
        }))
      }
      if (manage.source === 'tx') {
        if (!txAlbums.enabled) return []
        return txAlbums.albums.map((item: any) => ({
          kind: 'album' as const,
          key: 'alb_tx_' + String(item.id),
          source: 'tx' as const,
          item,
        }))
      }
      return []
    }
    if (manage.tab === 'artists') {
      return wyArtists.artists.map((artist: any) => ({
        kind: 'artist' as const,
        key: 'art_wy_' + String(artist.id),
        artist,
      }))
    }
    return []
  }, [
    manage.tab,
    manage.rows,
    manage.source,
    wyAlbums.enabled,
    wyAlbums.albums,
    txAlbums.enabled,
    txAlbums.albums,
    wyArtists.artists,
  ])

  return { rows, refresh }
}

export const MineListRowItem = memo(
  ({
    row,
    onOpenPlaylist,
    onOpenOnlinePlaylist,
    platformTitle,
    onShowMenu,
    rowIndex,
    dragSource,
    translateY,
    onDragStart,
    onDragMove,
    onDragEnd,
    onDragCancel,
  }: {
    row: MineListRow
    onOpenPlaylist: (listId: string) => void
    onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
    platformTitle: string
    onShowMenu: (item: ListRow, position: Position) => void
    rowIndex?: number
    dragSource?: boolean
    translateY?: Animated.Value
    onDragStart?: (index: number) => void
    onDragMove?: (dy: number) => void
    onDragEnd?: () => void
    onDragCancel?: () => void
  }) => {
    if (row.kind === 'album') {
      return row.source === 'wy' ? (
        <SubscribedAlbumRow item={row.item} />
      ) : (
        <TxSubscribedAlbumRow item={row.item} />
      )
    }
    if (row.kind === 'artist') return <FollowedArtistRow artist={row.artist} />
    return (
      <PlaylistRowItem
        item={row.row}
        onOpenPlaylist={onOpenPlaylist}
        onOpenOnlinePlaylist={onOpenOnlinePlaylist}
        platformTitle={platformTitle}
        onShowMenu={onShowMenu}
        rowIndex={rowIndex}
        dragSource={dragSource}
        translateY={translateY}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
      />
    )
  }
)

const styles = createStyle({
  playlistTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 14,
  },
  playlistTabText: {
    flex: 1,
  },
  playlistTabContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistTabBtn: {
    minHeight: 27,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
  },
  createChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    marginLeft: 8,
  },
  createChipText: {
    marginLeft: 4,
  },
  openMylistBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    marginLeft: 8,
  },
  playlistTabLabelSelected: {
    fontWeight: '600',
  },
  tabGap: {
    marginLeft: 8,
  },
  playlistActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistCard: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
    paddingHorizontal: 15,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  playlistMainButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistMenuBtn: {
    alignSelf: 'stretch',
    width: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistDragHandle: {
    paddingHorizontal: 6,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistCover: {
    width: 70,
    height: 70,
    borderRadius: 8,
  },
  playlistInfo: {
    flex: 1,
    minWidth: 0,
    marginLeft: 15,
  },
  playlistTitle: {
    fontWeight: '500',
    marginBottom: 5,
  },
  dialogBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    backgroundColor: 'transparent',
  },
  dialogPanel: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 14,
    borderWidth: 1,
    padding: 16,
  },
  dialogTitle: {
    marginBottom: 12,
  },
  dialogInput: {
    borderRadius: 8,
  },
  dialogActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
  },
  dialogBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
})

export const PlatformPlaylistDialogs = memo(({ state }: { state: PlaylistManageState }) => {
  const theme = useTheme()
  const t = useI18n()
  const { onlineMenu, closeOnlineMenu, nameDialog, nameText, setNameText, closeNameDialog } = state
  const { openRenameDialog, runOnlineAction, source, platformTitle } = state
  const menuRef = useRef<MenuType>(null)

  const items: Menus =
    onlineMenu == null
      ? []
      : onlineMenu.item.origin === 'created'
        ? [
            ...(source === 'wy' ? [{ action: 'rename', label: t('playlist_rename_action') }] : []),
            { action: 'delete', label: t('playlist_delete_action') },
          ]
        : [{ action: 'unfav', label: t('uncollect') }]

  useEffect(() => {
    if (!onlineMenu) return
    const raf = requestAnimationFrame(() => menuRef.current?.show(onlineMenu.pos))
    return () => cancelAnimationFrame(raf)
  }, [onlineMenu])

  return (
    <>
      {onlineMenu ? (
        <Menu
          ref={menuRef}
          menus={items}
          presentation="sheet"
          actionSheetInfo={{
            title: onlineMenu.item.name,
            subtitle: platformTitle,
            image: onlineMenu.item.cover,
          }}
          onPress={(menu) => {
            const row = onlineMenu.item
            closeOnlineMenu()
            if (menu.action === 'rename') openRenameDialog(row)
            else void runOnlineAction(menu.action as 'delete' | 'unfav', row)
          }}
        />
      ) : null}

      {nameDialog ? (
        <Modal transparent visible animationType="fade" onRequestClose={closeNameDialog}>
          <TouchableOpacity
            style={styles.dialogBackdrop}
            activeOpacity={1}
            onPress={closeNameDialog}
          >
            <TouchableOpacity
              activeOpacity={1}
              onPress={() => {}}
              style={[
                styles.dialogPanel,
                {
                  backgroundColor: theme['c-music-bar'] || theme['c-page-base'],
                  borderColor: theme['c-surface-border'],
                },
              ]}
            >
              <Text size={16} color={theme['c-font']} style={styles.dialogTitle}>
                {nameDialog.mode === 'create'
                  ? t('playlist_create_action')
                  : t('playlist_rename_action')}
              </Text>
              <Input
                value={nameText}
                onChangeText={setNameText}
                placeholder={t('playlist_name_label')}
                autoFocus
                style={[
                  styles.dialogInput,
                  { backgroundColor: theme['c-primary-input-background'] },
                ]}
              />
              <View style={styles.dialogActions}>
                <TouchableOpacity
                  style={[styles.dialogBtn, { backgroundColor: theme['c-button-background'] }]}
                  activeOpacity={0.8}
                  onPress={closeNameDialog}
                >
                  <Text color={theme['c-button-font']}>{t('cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.dialogBtn,
                    {
                      marginLeft: 10,
                      backgroundColor: theme['c-primary-light-700-alpha-500'],
                    },
                  ]}
                  activeOpacity={0.8}
                  onPress={() => {
                    const text = nameText.trim()
                    if (!text) return
                    const dialog = nameDialog
                    closeNameDialog()
                    void runOnlineAction(
                      dialog.mode === 'create' ? 'create' : 'rename',
                      dialog.item,
                      text
                    )
                  }}
                >
                  <Text color={theme['c-primary']}>{t('confirm')}</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </TouchableOpacity>
        </Modal>
      ) : null}
    </>
  )
})
