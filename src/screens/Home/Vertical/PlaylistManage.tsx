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
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, TouchableOpacity, View } from 'react-native'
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

type ListRow = {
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

interface PlaylistManageProps {
  /** 当前用户来源：本地 或 平台用户（切换后歌单区展示对应用户的歌单） */
  source: MyPageSource
  onOpenPlaylist: (listId: string) => void
  /** 平台歌单行点击：推入歌单详情屏 */
  onOpenOnlinePlaylist: (info: OnlinePlaylistInfo) => void
}

export default memo(({
  source,
  onOpenPlaylist,
  onOpenOnlinePlaylist,
}: PlaylistManageProps) => {
  const theme = useTheme()
  const t = useI18n()
  const [tab, setTab] = useState<MyListCategory>('created')
  const allList = useMyList()
  const [infoMap, setInfoMap] = useState<Map<string, { covers: string[]; total: number }>>(
    () => new Map(infoCache)
  )
  const listToolsRef = useRef<MyListToolsType>(null)
  const platformData = usePlatformUserData(source)
  const platformTitle = MY_PAGE_SOURCES.find((item) => item.id === source)?.title ?? ''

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
    // 与缓存逐项对比：封面/歌曲数全部一致则不触发任何更新（FlatList 不重渲染）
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

  const handleCreate = useCallback(() => {
    // 追加到用户列表末尾（position==-1 是重命名模式，必须传有效位置）
    listToolsRef.current?.showCreate(listState.userList.length)
  }, [])

  const handleShowMenu = useCallback((item: ListRow, position: Position) => {
    if (!item.listInfo) return
    listToolsRef.current?.showMenu({ listInfo: item.listInfo, index: item.userIndex }, position)
  }, [])

  const renderCover = useCallback(
    (covers: string[]) => {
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
      if (covers.length === 1) {
        return <Image url={covers[0]} style={styles.playlistCover} />
      }
      return (
        <View
          style={[
            styles.playlistCover,
            { backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        />
      )
    },
    [theme]
  )

  const renderRow = useCallback(
    ({ item }: { item: ListRow }) => {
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
                <Text
                  size={13}
                  numberOfLines={1}
                  style={styles.playlistTitle}
                  color={theme['c-font']}
                >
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
          <PlaylistRowMoreBtn item={item} onShowMenu={handleShowMenu} />
        </View>
      )
    },
    [theme, t, onOpenPlaylist, onOpenOnlinePlaylist, platformTitle, renderCover, handleShowMenu]
  )

  return (
    <View style={styles.section}>
      <View style={styles.playlistTabs}>
        <View style={styles.playlistTabText}>
          {(['created', 'collected'] as const).map((key, index) => (
            <TouchableOpacity
              key={key}
              style={[styles.playlistTabBtn, index > 0 && styles.collectedTab]}
              activeOpacity={0.72}
              onPress={() => setTab(key)}
            >
              <Text
                size={17}
                style={styles.playlistTabLabel}
                color={tab === key ? theme['c-font'] : theme['c-font-label']}
              >
                {key === 'created'
                  ? `${t('my_page_tab_created')} ${createdCount}`
                  : `${t('my_page_tab_collected')} ${collectedCount}`}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.playlistActions}>
          {tab === 'created' ? (
            <TouchableOpacity style={styles.playlistActionBtn} activeOpacity={0.65} onPress={handleCreate}>
              <Icon name="add_folder" size={20} color={theme['c-font-label']} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      {rows.length ? (
        <FlatList
          style={styles.playlistList}
          data={rows}
          renderItem={renderRow}
          keyExtractor={(item) => item.id}
          scrollEnabled={false}
        />
      ) : null}
      {/* 复用「我的列表」菜单/弹层栈（新建/重命名/排序/去重/导入导出/同步/删除），不渲染列表本体 */}
      <MyListTools showList={false} ref={listToolsRef} />
    </View>
  )
})

const styles = createStyle({
  // 对齐 LE slot48 样式表（2026-10-03 逆向）：无容器，纯间距 + 平铺
  section: {
    // 与上方插件管理（音源测试）拉开距离
    marginTop: 20,
    marginBottom: 8,
  },
  playlistTabs: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  playlistTabText: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  playlistTabBtn: {
    minHeight: 30,
    justifyContent: 'center',
  },
  playlistTabLabel: {
    fontWeight: '700',
  },
  collectedTab: {
    marginLeft: 18,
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
  playlistList: {
    width: '100%',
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
