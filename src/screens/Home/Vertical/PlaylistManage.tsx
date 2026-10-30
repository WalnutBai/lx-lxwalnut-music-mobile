/**
 * 样式四「我的」页 · 歌单管理区块（位于插件管理下方，2026-10-03）
 *
 * 布局 1:1 对齐 LE Music 1.3.9 逆向结果（同一套 lx-music 架构的闭源改包，
 * 样式取自其 hbc 反编译样式表 slot48，见 .tmp/le_apk/le_decomp.js 578704 起）：
 * - 不是容器卡片：section 纯 marginBottom 间距，tab 标题与列表直挺挺平铺在页面上
 * - playlistTabs：左侧「自建歌单 N / 收藏歌单 N」两个文字 tab（size 17 / fontWeight 700，
 *   选中 c-font、未选中 c-font-label），右侧 playlistActions 按钮组（add_folder 图标 30x30）
 * - playlistCard：封面 64x64 圆角 8（≥2 张封面时 2x2 拼图 32x32/格）+ playlistInfo
 *   （标题 size 13 / fontWeight 500 / marginBottom 5，副题 size 12 c-font-label「N 首 · xx歌单」）
 *   + 右上角绝对定位三点菜单按钮 playlistMenuBtn（无背景纯三点符号，弹出复用的「我的列表」歌单菜单栈）
 *
 * ## 2026-10-30 结构改造（管理员批准）：这里不再自带滚动容器
 *
 * 旧实现是「页面 `ScrollView` 里嵌一个 `FlatList`（`scrollEnabled={false}`）」。那不是虚拟化，
 * 而是 RN 明确禁止的**嵌套 VirtualizedList**：告警照样报，纵向虚拟化等于零，长列表全量渲染。
 *
 * 现在把这个文件拆成 **一个数据 hook + 四个可嵌入的展示件**，由 `MyPage` 的**页面级 `FlatList`**
 * 统一持有滚动与虚拟化，本文件不再渲染任何滚动容器：
 * - `usePlaylistManage()`  —— tab / 计数 / 行数据 / 菜单 ref（逻辑全在这）
 * - `PlaylistTabs`         —— 那一行 tab + 新建按钮（页面列表里的一个 item）
 * - `PlaylistRowItem`      —— 单条歌单行（页面列表里的一个 item，**行级虚拟化由此生效**）
 * - `PlaylistTools`        —— 「我的列表」菜单栈（不渲染列表本体，挂在页面根部）
 * - `useMineListRows()`    —— 当前 tab 的行数据：歌单行 / 收藏专辑行 / 收藏歌手行统一成一个联合类型
 * - `MineListRowItem`      —— 一行的渲染分发
 *
 * 收藏专辑/歌手两个 tab **不再**用那几个 view 的 `embedded` 模式（`scrollEnabled={!embedded}`
 * 是「关内层滚动假装内嵌」，正是嵌套虚拟化的原型），改用 @画布 2026-10-30 出的
 * 「行组件 + 数据 hook」出口（`SubscribedAlbumRow` / `TxSubscribedAlbumRow` / `FollowedArtistRow`）。
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useMyList } from '@/store/list/hook'
import { getListMusics } from '@/core/list'
import listState from '@/store/list/state'
import { LIST_IDS } from '@/config/constant'
import { getUserListOrigin, type MyListCategory } from '@/screens/Home/Views/Mylist/listCategory'
import MyListTools, {
  type MyListToolsType,
} from '@/screens/Home/Views/Mylist/MyList'
import type { Position } from '@/components/common/Menu'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { usePlatformUserData, MY_PAGE_SOURCES, type MyPageSource, type OnlinePlaylistInfo } from './platformUserData'
import { useWySubscribedAlbums, useTxSubscribedAlbums, useWyFollowedArtists } from '@/store/user/hook'
// 收藏专辑/收藏歌手：用 @画布 2026-10-30 新出的「行组件 + 数据 hook」出口，
// **不再**用那几个 view 的 embedded 模式 —— 那是「关掉内层滚动假装内嵌」，正是嵌套虚拟化的原型。
import { useSubscribedAlbumRows, SubscribedAlbumRow } from '@/screens/Home/Views/SubscribedAlbums'
import { useTxSubscribedAlbumRows, TxSubscribedAlbumRow } from '@/screens/Home/Views/TxSubscribedAlbums'
import { useFollowedArtistRows, FollowedArtistRow } from '@/screens/Home/Views/FollowedArtists'

export type ListRow = {
  id: string
  name: string
  /** 本地歌单：前 4 首封面做 2x2 拼图 */
  covers: string[]
  /** 平台歌单：单张封面（本地行为空串） */
  cover: string
  total: number
  origin: MyListCategory
  /** 本地歌单原始信息（复用 MyList 三点菜单栈用），平台行为 null */
  listInfo: LX.List.MyListInfo | null
  /** 在完整用户歌单列表中的下标（菜单内新建/导入的插入位置语义） */
  userIndex: number
  /** 平台歌单详情信息（点击推入歌单详情屏），本地行为 null */
  onlineInfo: OnlinePlaylistInfo | null
}

/** 歌单管理 tab：created/collected 全平台通用；albums/artists 仅接口已接入的平台展示（tx/wy 专辑，wy 歌手） */
export type ManageTab = MyListCategory | 'albums' | 'artists'

const MOSAIC_COUNT = 4

/** 会话级缓存：本地歌单封面拼图/歌曲数跨挂载保留，重复进入数据未变则零更新（固定缓存模式） */
const infoCache = new Map<string, { covers: string[]; total: number }>()

const isSameInfo = (
  a: { covers: string[]; total: number },
  b: { covers: string[]; total: number },
) =>
  a.total === b.total &&
  a.covers.length === b.covers.length &&
  a.covers.every((url, index) => url === b.covers[index])

/** 歌单行右侧三点菜单按钮（对齐 LE playlistMenuBtn 定位，无圆片底、纯三点符号），measure 后按屏幕位置弹菜单 */
const PlaylistRowMoreBtn = memo(({ item, onShowMenu }: {
  item: ListRow
  onShowMenu: (item: ListRow, position: Position) => void
}) => {
  const theme = useTheme()
  const btnRef = useRef<TouchableOpacity>(null)

  const handleShow = () => {
    if (!item.listInfo) return
    btnRef.current?.measure?.((fx, fy, width, height, px, py) => {
      onShowMenu(item, {
        x: Math.ceil(px),
        y: Math.ceil(py),
        w: Math.ceil(width),
        h: Math.ceil(height),
      })
    })
  }

  return (
    <TouchableOpacity
      ref={btnRef}
      style={styles.playlistMenuBtn}
      activeOpacity={0.72}
      onPress={handleShow}
    >
      <Icon name="dots-vertical" size={14} color={theme['c-font-label']} />
    </TouchableOpacity>
  )
})

export interface PlaylistManageArgs {
  /** 当前用户来源：本地 或 平台用户（切换后歌单区展示对应用户的歌单） */
  source: MyPageSource
  onOpenPlaylist: (listId: string) => void
  /** 平台歌单行点击：推入歌单详情屏 */
  onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
}

/**
 * 歌单区的全部状态与数据。放在 hook 里，是为了让页面级 `FlatList` 能把 tab 与每一行当成 item，
 * 而不是再把一个列表塞进另一个列表。
 */
export const usePlaylistManage = ({
  source,
  onOpenPlaylist,
  onOpenOnlinePlaylist,
}: PlaylistManageArgs) => {
  const [tab, setTab] = useState<ManageTab>('created')
  const allList = useMyList()
  const [infoMap, setInfoMap] = useState<Map<string, { covers: string[]; total: number }>>(
    () => new Map(infoCache)
  )
  const toolsRef = useRef<MyListToolsType>(null)
  const platformData = usePlatformUserData(source)
  const platformTitle = MY_PAGE_SOURCES.find((item) => item.id === source)?.title ?? ''

  // 各平台已接入的收藏专辑/收藏歌手数据（读 store 缓存，进入对应 tab 后由视图自行拉取）
  const wyAlbums = useWySubscribedAlbums()
  const txAlbums = useTxSubscribedAlbums()
  const wyArtists = useWyFollowedArtists()

  // 当前平台可用的 tab 集合：本地/酷狗无收藏专辑歌手接口，QQ 只接了收藏专辑，网易两者都有
  const tabs = useMemo<ManageTab[]>(() => {
    if (source === 'wy') return ['created', 'collected', 'albums', 'artists']
    if (source === 'tx') return ['created', 'collected', 'albums']
    return ['created', 'collected']
  }, [source])

  // 切换平台后当前 tab 不再可用（如从网易的「收藏歌手」切到酷狗）→ 回退到自建歌单
  useEffect(() => {
    setTab((prev) => (tabs.includes(prev) ? prev : 'created'))
  }, [tabs])

  // 用户歌单（去掉试听/收藏两个内置列表），按 origin 分组
  const userLists = useMemo(
    () => allList.filter((list) => list.id !== LIST_IDS.DEFAULT && list.id !== LIST_IDS.LOVE),
    [allList]
  )
  const listsByOrigin = useMemo(() => {
    const result: Record<MyListCategory, typeof userLists> = { created: [], collected: [] }
    for (const list of userLists) result[getUserListOrigin(list)].push(list)
    return result
  }, [userLists])

  // 封面/歌曲数：取歌单前 4 首的 picUrl 供 2x2 拼图（对齐 LE 的 mosaicCover）；仅本地用户需要
  const refreshInfo = useCallback(async () => {
    if (source !== 'local') return
    const entries = await Promise.all(
      userLists.map(async (list) => {
        try {
          const musics = await getListMusics(list.id)
          const covers = musics
            .slice(0, MOSAIC_COUNT)
            .map((music) => music.meta?.picUrl)
            .filter((url): url is string => typeof url === 'string' && url.length > 0)
          return [list.id, { covers, total: musics.length }] as const
        } catch {
          return [list.id, { covers: [] as string[], total: 0 }] as const
        }
      })
    )
    const next = new Map(entries)
    // 与缓存逐项对比：封面/歌曲数全部一致则不触发任何更新（列表行不重渲染）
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
    // 专辑/歌手 tab 的内容由专用视图渲染，不走歌单行数据
    if (tab === 'albums' || tab === 'artists') return []
    // 平台用户：行直接来自该平台 store 里的用户歌单（封面单张、无本地拼图、无三点菜单）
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

  // tab 计数跟随当前用户来源：平台用户时展示该平台的歌单数，本地时展示本地歌单数
  const createdCount =
    source === 'local' ? listsByOrigin.created.length : platformData.created.length
  const collectedCount =
    source === 'local' ? listsByOrigin.collected.length : platformData.collected.length
  // 收藏专辑/歌手计数：来自各平台 store（首次进入对应 tab 拉取后才非 0）
  const albumsCount = source === 'wy' ? wyAlbums.length : source === 'tx' ? txAlbums.length : 0
  const artistsCount = source === 'wy' ? wyArtists.length : 0

  const tabCount = useCallback((key: ManageTab) =>
    key === 'created'
      ? createdCount
      : key === 'collected'
        ? collectedCount
        : key === 'albums'
          ? albumsCount
          : artistsCount, [createdCount, collectedCount, albumsCount, artistsCount])

  const t = useI18n()
  const tabLabel = useCallback((key: ManageTab) =>
    key === 'created'
      ? t('my_page_tab_created')
      : key === 'collected'
        ? t('my_page_tab_collected')
        : key === 'albums'
          ? t('collect_album')
          : t('collect_artist'), [t])

  const handleCreate = useCallback(() => {
    // 追加到用户列表末尾（position==-1 是重命名模式，必须传有效位置）
    toolsRef.current?.showCreate(listState.userList.length)
  }, [])

  const handleShowMenu = useCallback((item: ListRow, position: Position) => {
    if (!item.listInfo) return
    toolsRef.current?.showMenu({ listInfo: item.listInfo, index: item.userIndex }, position)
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
    /** 下拉刷新用：重算本地歌单封面拼图/歌曲数（平台歌单走 store，本身已有事件驱动） */
    refresh: refreshInfo,
    onOpenPlaylist,
    onOpenOnlinePlaylist,
    /** 收藏专辑 tab 要渲染哪个平台视图（null = 当前平台没有该接口，渲染空态） */
    albumView: (source === 'wy' ? 'wy' : source === 'tx' ? 'tx' : null) as 'wy' | 'tx' | null,
    /** 收藏歌手 tab 只有网易接了接口 */
    artistView: (source === 'wy' ? 'wy' : null) as 'wy' | null,
    /** 「新建歌单」按钮只属于本地列表的「自建」tab */
    canCreate: source === 'local' && tab === 'created',
  }
}

export type PlaylistManageState = ReturnType<typeof usePlaylistManage>

/**
 * tab 行 + 新建按钮。作为页面列表的一个 item 渲染（旧实现用横向 `ScrollView`，
 * 4 个 tab 一行放不下时滚动；这里保持同样的横向滚动行为，但它是**横向**容器，不与纵向虚拟化冲突）。
 */
export const PlaylistTabs = memo(({ state }: { state: PlaylistManageState }) => {
  const theme = useTheme()
  const { tabs, tab, setTab, tabCount, tabLabel, canCreate, handleCreate } = state

  return (
    <View style={styles.playlistTabs}>
      {/*
        tab 行保持横向可滚：4 个 tab（网易：自建/收藏/收藏专辑/收藏歌手）在窄屏一行放不下。
        这是**横向**容器、单元数固定（2~4 个），不与纵向虚拟化冲突；不套 HorizontalRow
        （那是给「单元数随数据变」的行用的，固定几项反而更轻）。
      */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.playlistTabText}
        contentContainerStyle={styles.playlistTabContent}
      >
        {/*
          胶囊式页签（对齐下游 `WalnutMiuixChip`：圆角 999、水平内距 14、垂直内距 8、字号 13、
          选中加粗 `WalnutMiuixSurfaces.kt:378/393/394/406-407`）。
          旧版是 17sp 粗体纯文字，和下游不是同一种控件——这也是「看起来没改动」的主要来源之一。
        */}
        {tabs.map((key, index) => {
          const selected = tab === key
          return (
          <TouchableOpacity
            key={key}
            style={[
              styles.playlistTabBtn,
              index > 0 && styles.tabGap,
              selected && { backgroundColor: theme['c-primary-light-700-alpha-500'] },
            ]}
            activeOpacity={0.72}
            onPress={() => setTab(key)}
            accessibilityState={{ selected }}
          >
            <Text
              size={13}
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
        {/* 新建歌单只属于本地列表（平台用户歌单由平台方管理，App 内创建只会落到本地列表区造成混淆） */}
        {canCreate ? (
          <TouchableOpacity style={styles.playlistActionBtn} activeOpacity={0.65} onPress={handleCreate}>
            <Icon name="add_folder" size={20} color={theme['c-font-label']} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  )
})

/** 单条歌单行（页面列表的一个 item）。本地行带三点菜单，平台行点击推详情、无菜单。 */
export const PlaylistRowItem = memo(({
  item,
  onOpenPlaylist,
  onOpenOnlinePlaylist,
  platformTitle,
  onShowMenu,
}: {
  item: ListRow
  onOpenPlaylist: (listId: string) => void
  onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
  platformTitle: string
  onShowMenu: (item: ListRow, position: Position) => void
}) => {
  const theme = useTheme()
  const t = useI18n()

  const renderCover = (covers: string[]) => {
    // 2x2 拼图（LE mosaicCover 64x64 wrap + 32x32/格）；单张直接铺满，无图用占位底
    if (covers.length >= 2) {
      return (
        <View style={styles.mosaicCover}>
          {covers.slice(0, MOSAIC_COUNT).map((url, index) => (
            <Image key={index} url={url} style={styles.mosaicImage} />
          ))}
        </View>
      )
    }
    if (covers.length === 1) return <Image url={covers[0]} style={styles.playlistCover} />
    return (
      <View
        style={[styles.playlistCover, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}
      />
    )
  }

  // 平台歌单行：单张封面 + 「N 首 · 平台名」，点击推入歌单详情屏，无三点菜单
  if (item.onlineInfo) {
    return (
      <View style={styles.playlistCard}>
        <TouchableOpacity
          style={styles.playlistMainButton}
          activeOpacity={0.78}
          onPress={() => onOpenOnlinePlaylist(item.onlineInfo as OnlinePlaylistInfo)}
        >
          {item.cover ? (
            <Image url={item.cover} style={styles.playlistCover} />
          ) : (
            <View
              style={[
                styles.playlistCover,
                { backgroundColor: theme['c-primary-light-700-alpha-500'] },
              ]}
            />
          )}
          <View style={styles.playlistInfo}>
            <Text size={13} numberOfLines={1} style={styles.playlistTitle} color={theme['c-font']}>
              {item.name}
            </Text>
            <Text size={12} numberOfLines={1} color={theme['c-font-label']}>
              {t('my_page_count_songs', { num: item.total })} · {platformTitle}
            </Text>
          </View>
        </TouchableOpacity>
      </View>
    )
  }

  // 本地歌单行：结构对齐 LE——playlistCard 外壳 + 主按钮 paddingRight 40 留出三点菜单位
  return (
    <View style={styles.playlistCard}>
      <TouchableOpacity
        style={styles.playlistMainButton}
        activeOpacity={0.78}
        onPress={() => onOpenPlaylist(item.id)}
      >
        {renderCover(item.covers)}
        <View style={styles.playlistInfo}>
          <Text size={13} numberOfLines={1} style={styles.playlistTitle} color={theme['c-font']}>
            {item.name}
          </Text>
          <Text size={12} numberOfLines={1} color={theme['c-font-label']}>
            {t('my_page_count_songs', { num: item.total })} ·{' '}
            {item.origin === 'created' ? t('my_page_tab_created') : t('my_page_tab_collected')}
          </Text>
        </View>
      </TouchableOpacity>
      <PlaylistRowMoreBtn item={item} onShowMenu={onShowMenu} />
    </View>
  )
})

/** 「我的列表」菜单/弹层栈（新建/重命名/排序/去重/导入导出/同步/删除），不渲染列表本体。 */
export const PlaylistTools = memo(({ toolsRef }: { toolsRef: PlaylistManageState['toolsRef'] }) => {
  return <MyListTools showList={false} ref={toolsRef} />
})

/** 页面级列表的一行（三种来源统一成一个联合类型，外层 FlatList 只认 key） */
export type MineListRow =
  | { kind: 'playlist'; key: string; row: ListRow }
  | { kind: 'album'; key: string; source: 'wy' | 'tx'; item: unknown }
  | { kind: 'artist'; key: string; artist: unknown }

/**
 * 某个 tab 下的行数据（歌单行 / 收藏专辑行 / 收藏歌手行），供页面级 FlatList 直接消费。
 *
 * 三个数据 hook **无条件调用**（hooks 规则），但只有当前 tab 对应的那一份会被取用；
 * 它们内部都是「读 store + 首次为空才拉一次」，不会因为多调两个就多发请求。
 *
 * enabled === false（未登录 / 无 cookie）时该 tab **返回空数组、不返回占位行** ——
 * 这是 @画布 给的契约第 1 条：别用空数组顶出一个「有分区标题、没内容」的空壳。
 */
export const useMineListRows = (
  manage: PlaylistManageState
): { rows: MineListRow[]; refresh: () => void } => {
  const wyAlbums = useSubscribedAlbumRows()
  const txAlbums = useTxSubscribedAlbumRows()
  const wyArtists = useFollowedArtistRows()

  /*
    当前 tab 的刷新动作（下拉刷新用）。收藏专辑/歌手的重拉在 @画布 的 hook 里，
    本地歌单的封面/曲数重算在本文件的 `refreshInfo`；平台歌单与收藏数是 store 响应式，
    不需要额外请求 —— 所以这里只派发当前 tab 真正需要的那一条，不做「全都刷一遍」。
  */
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

/** 一行的渲染分发（页面 enderItem 只调它，保持稳定引用） */
export const MineListRowItem = memo(({
  row,
  onOpenPlaylist,
  onOpenOnlinePlaylist,
  platformTitle,
  onShowMenu,
}: {
  row: MineListRow
  onOpenPlaylist: (listId: string) => void
  onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
  platformTitle: string
  onShowMenu: (item: ListRow, position: Position) => void
}) => {
  if (row.kind === 'album') {
    // 两个平台的专辑行各自固定了爱心按钮开关，调用点不需要按 source 判断
    return row.source === 'wy'
      ? <SubscribedAlbumRow item={row.item} />
      : <TxSubscribedAlbumRow item={row.item} />
  }
  if (row.kind === 'artist') return <FollowedArtistRow artist={row.artist} />
  return (
    <PlaylistRowItem
      item={row.row}
      onOpenPlaylist={onOpenPlaylist}
      onOpenOnlinePlaylist={onOpenOnlinePlaylist}
      platformTitle={platformTitle}
      onShowMenu={onShowMenu}
    />
  )
})

const styles = createStyle({
  // 对齐 LE slot48 样式表（2026-10-03 逆向）：无容器，纯间距 + 平铺
  // ⚠️ 2026-10-30：原来这里还有 `section.marginTop: 20`，现在整块由页面列表的 item 承载，
  // 间距交给页面级 `SectionHeader` / item 自身，这里不再保留外层容器样式。
  playlistTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    // 与上方插件管理卡拉开距离（原来是外层 section.marginTop: 20 提供的，改造后由本行自己带）
    marginTop: 20,
    marginBottom: 14,
  },
  // 横向内容行（4 个 tab 超宽时换行滚动由外层 item 决定；此处只排布）
  playlistTabText: {
    flex: 1,
  },
  playlistTabContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // 胶囊页签（下游 `WalnutMiuixSurfaces.kt:378/393/394`）：圆角全圆、内距 h14·v8、最小高 32
  playlistTabBtn: {
    minHeight: 32,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
  },
  playlistTabLabelSelected: {
    fontWeight: '600',
  },
  // 胶囊之间 8dp（下游 `ElasticChipRow.kt:103` gap 8dp），旧版是文字 tab 的 18dp
  tabGap: {
    marginLeft: 8,
  },
  playlistActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistActionBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 3,
  },
  // 对齐 LE playlistCard：relative 外壳 + minHeight 64；marginBottom 从 LE 的 4 加大到 8（行间距）
  playlistCard: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    marginBottom: 8,
  },
  // 对齐 LE playlistMainButton：paddingRight 40 给三点菜单留位
  playlistMainButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    paddingRight: 40,
  },
  // 对齐 LE playlistMenuBtn：绝对定位右上角 32x32（无背景，只显示三点符号）
  playlistMenuBtn: {
    position: 'absolute',
    top: 6,
    right: 0,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playlistCover: {
    width: 64,
    height: 64,
    borderRadius: 8,
  },
  mosaicCover: {
    width: 64,
    height: 64,
    borderRadius: 8,
    overflow: 'hidden',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  mosaicImage: {
    width: 32,
    height: 32,
  },
  playlistInfo: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
  },
  playlistTitle: {
    fontWeight: '500',
    marginBottom: 5,
  },
})
