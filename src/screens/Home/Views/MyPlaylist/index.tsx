import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { SvgIcon } from '@/components/common/SvgIcon'
import { PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import {
  useWyFollowedArtists,
  useWySubscribedAlbums,
  useWySubscribedPlaylists,
  useWyUid,
} from '@/store/user/hook'
import { type ListInfoItem } from '@/store/songlist/state'
import DailyRec from '../DailyRec'
import SonglistDetail from '../../../SonglistDetail'
import FollowedArtists from '../FollowedArtists'
import SubscribedAlbums from '../SubscribedAlbums'
import AlbumListItem from '../SubscribedAlbums/ListItem'
import PlaylistList, { isCollectedWyPlaylist } from './PlaylistList'
import { startWyHeartbeat } from './heartbeat'
import wy from '@/utils/musicSdk/wy'
import { confirmDialog, getRowInfo, TEMP_FILE_PATH, toast } from '@/utils/tools'
import { selectFile, unlink } from '@/utils/fs'
import type { FileType } from 'react-native-file-system'
import PlatformSwitcher from '../PlatformSwitcher'
import OnlinePlaylistCard from '../OnlinePlaylistCard'
import { setPlaylistTitle } from '@/core/common'
import { playOnlineList } from '@/core/list'
import { registerOnlinePlaylistBackHandler } from '@/utils/onlinePlaylistBackState'
import ListItem from '@/components/OnlineList/ListItem'
import OnlineList, { type OnlineListType } from '@/components/OnlineList'
import Menu, { type MenuType, type Position } from '@/components/common/Menu'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import { addTempPlayList } from '@/core/player/tempPlayList'
import { usePlayMusicInfo } from '@/store/player/hook'
import { log } from '@/utils/log'
import { readMetadata } from '@/utils/localMediaMetadata'
import { peekJumpIntent, clearJumpIntent, getPlayingMusicInfo, scrollToPlayingWhenReady } from '@/core/jumpIntent'

type Page =
  'home' | 'daily' | 'liked' | 'playlists' | 'collected' | 'albums' | 'artists' | 'fm' | 'newAlbums' | 'cloud'

type AlbumItem = {
  id: string
  mid?: string
  name: string
  picUrl: string
  artistName: string
  artists: { name: string }[]
  size: string
  source: 'wy'
}
type UnknownObject = Record<string, unknown>

const readValue = (value: unknown, key: string): unknown => {
  if (value === null || typeof value !== 'object' || !(key in value)) return undefined
  const object = value as UnknownObject
  return object[key]
}

const readString = (value: unknown, ...keys: string[]): string => {
  for (const key of keys) {
    const candidate = readValue(value, key)
    if (typeof candidate === 'string' && candidate) return candidate
    if (typeof candidate === 'number') return String(candidate)
  }
  return ''
}

const readList = (value: unknown, keys: string[] = []): unknown[] => {
  if (Array.isArray(value)) return value
  for (const key of keys) {
    const candidate = readValue(value, key)
    if (Array.isArray(candidate)) return candidate
  }
  return []
}

const PersonalFmPage = memo(
  ({
    initialScrollToInfo = null,
  }: {
    /** 长按播放器定位：列表加载完成后滚到这首歌 */
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
  const listRef = useRef<OnlineListType>(null)
  const playMusicInfo = usePlayMusicInfo()
  const mountedRef = useRef(true)
  const loadSequenceRef = useRef(0)

  // 长按播放器定位：FM 每次都是新拉的随机列表，等目标歌曲进列表后再滚过去
  useEffect(() => {
    if (!initialScrollToInfo) return
    return scrollToPlayingWhenReady(
      () => listRef.current?.getList(),
      (info) => listRef.current?.scrollToInfo(info),
      initialScrollToInfo
    )
  }, [initialScrollToInfo])

  const load = useCallback((trigger: 'initial' | 'refresh' = 'refresh') => {
    const requestId = ++loadSequenceRef.current
    const startedAt = Date.now()
    log.info('[网易页面][开始加载]', { feature: '私人 FM', requestId, trigger })
    listRef.current?.setStatus(trigger === 'initial' ? 'loading' : 'refreshing')
    wy.extended
      .getPersonalFm()
      .then((nextList) => {
        const superseded = requestId !== loadSequenceRef.current
        if (!mountedRef.current || superseded) {
          log.warn('[网易页面][忽略过期响应]', {
            feature: '私人 FM',
            requestId,
            durationMs: Date.now() - startedAt,
            reason: mountedRef.current ? 'superseded' : 'unmounted',
          })
          return
        }
        log.info('[网易页面][加载成功]', {
          feature: '私人 FM',
          requestId,
          durationMs: Date.now() - startedAt,
          nextCount: nextList.length,
        })
        listRef.current?.setList(nextList)
        listRef.current?.setStatus('idle')
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error('[网易页面][加载失败]', {
          feature: '私人 FM',
          requestId,
          trigger,
          durationMs: Date.now() - startedAt,
          superseded,
          mounted: mountedRef.current,
          error: error instanceof Error ? error.stack || error.message : String(error),
        })
        if (mountedRef.current && !superseded) {
          listRef.current?.setStatus('error')
          toast(`私人 FM 加载失败: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load('initial')
    return () => {
      mountedRef.current = false
      loadSequenceRef.current++
      log.info('[网易页面][离开]', {
        feature: '私人 FM',
        lastRequestId: loadSequenceRef.current,
      })
    }
  }, [load])

  const handlePlay = useCallback((index: number) => {
    const list = listRef.current?.getList() ?? []
    void playOnlineList('wy_personal_fm', list, index)
  }, [])

  return (
    <OnlineList
      ref={listRef}
      listId="wy_personal_fm"
      playingId={playMusicInfo.musicInfo?.id}
      onRefresh={() => load('refresh')}
      onLoadMore={() => {}}
      onPlayList={handlePlay}
      forcePlayList
    />
  )
})

const AlbumsPage = memo(() => {
  const theme = useTheme()
  const [list, setList] = useState<AlbumItem[]>([])
  const [loading, setLoading] = useState(false)
  const mountedRef = useRef(true)
  const loadSequenceRef = useRef(0)

  const load = useCallback((trigger: 'initial' | 'refresh' = 'refresh') => {
    const requestId = ++loadSequenceRef.current
    const startedAt = Date.now()
    log.info('[网易页面][开始加载]', { feature: '最新专辑', requestId, trigger })
    setLoading(true)
    wy.extended
      .getNewAlbums()
      .then((result: { list?: unknown[] }) => {
        const nextList = readList(result.list)
          .map((item) => {
            const artistName =
              readString(readValue(item, 'artist'), 'name') || readString(item, 'artistName')
            return {
              id: readString(item, 'id'),
              mid: readString(item, 'mid', 'albumMid'),
              name: readString(item, 'name') || '未命名专辑',
              picUrl: readString(item, 'picUrl', 'blurPicUrl'),
              artistName,
              artists: [{ name: artistName }],
              size: readString(item, 'size', 'albumSize'),
              source: 'wy' as const,
            }
          })
          .filter((item) => item.id)
        const superseded = requestId !== loadSequenceRef.current
        if (!mountedRef.current || superseded) {
          log.warn('[网易页面][忽略过期响应]', {
            feature: '最新专辑',
            requestId,
            durationMs: Date.now() - startedAt,
            reason: mountedRef.current ? 'superseded' : 'unmounted',
          })
          return
        }
        log.info('[网易页面][加载成功]', {
          feature: '最新专辑',
          requestId,
          durationMs: Date.now() - startedAt,
          nextCount: nextList.length,
        })
        setList(nextList)
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error('[网易页面][加载失败]', {
          feature: '最新专辑',
          requestId,
          trigger,
          durationMs: Date.now() - startedAt,
          superseded,
          mounted: mountedRef.current,
          error: error instanceof Error ? error.stack || error.message : String(error),
        })
        if (mountedRef.current && !superseded) {
          toast(`最新专辑加载失败: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
      .finally(() => {
        if (mountedRef.current && requestId === loadSequenceRef.current) setLoading(false)
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load('initial')
    return () => {
      mountedRef.current = false
      log.info('[网易页面][离开]', {
        feature: '最新专辑',
        lastRequestId: loadSequenceRef.current,
      })
    }
  }, [load])

  return (
    <View style={styles.page}>
      <ScrollView
        refreshControl={
          <RefreshControl colors={[theme['c-primary']]} refreshing={loading} onRefresh={load} />
        }
      >
        {list.map((item) => (
          <AlbumListItem key={item.id} item={item} showSubscribeButton />
        ))}
        {!loading && !list.length ? (
          <Text style={styles.emptyText} color={theme['c-font-label']}>
            暂无专辑
          </Text>
        ) : null}
      </ScrollView>
    </View>
  )
})

const CLOUD_LIST_ID = 'wy_cloud'
const CLOUD_ROW_INFO = getRowInfo('single')
const EMPTY_CLOUD_SELECTION: LX.Music.MusicInfoOnline[] = []

const CloudPage = memo(
  ({
    initialScrollToInfo = null,
  }: {
    /** 长按播放器定位：列表加载完成后滚到这首歌 */
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
  const theme = useTheme()
  const playMusicInfo = usePlayMusicInfo()
  const menuRef = useRef<MenuType>(null)
  const musicAddModalRef = useRef<MusicAddModalType>(null)
  const [songs, setSongs] = useState<LX.Music.MusicInfoOnline[]>([])
  const [loading, setLoading] = useState(false)
  const mountedRef = useRef(true)
  const loadSequenceRef = useRef(0)
  // 云盘是普通 ScrollView（非虚拟列表），滚动靠逐行 onLayout 量出来的偏移量
  const scrollViewRef = useRef<ScrollView>(null)
  const rowOffsetsRef = useRef<number[]>([])
  const pendingScrollIdRef = useRef<string | null>(initialScrollToInfo?.id ?? null)
  const [selected, setSelected] = useState<{
    musicInfo: LX.Music.MusicInfoOnline
    index: number
  } | null>(null)

  // 长按播放器定位：等数据到达、且目标行量出偏移量之后再滚
  useEffect(() => {
    const targetId = pendingScrollIdRef.current
    if (!targetId) return
    const index = songs.findIndex((item) => item.id === targetId)
    if (index < 0) return
    const timer = setTimeout(() => {
      const y = rowOffsetsRef.current[index]
      if (y == null) return
      pendingScrollIdRef.current = null
      scrollViewRef.current?.scrollTo({ y, animated: true })
    }, 300)
    return () => clearTimeout(timer)
  }, [songs])
  const menus = useMemo(
    () => [
      { action: 'playLater', label: '稍后播放' },
      { action: 'add', label: '添加到歌单' },
      { action: 'detail', label: '云盘详情' },
      { action: 'remove', label: '删除' },
    ],
    []
  )
  const load = useCallback((trigger: 'initial' | 'refresh' | 'mutation' = 'refresh') => {
    const requestId = ++loadSequenceRef.current
    const startedAt = Date.now()
    log.info('[网易页面][开始加载]', { feature: '云盘', requestId, trigger })
    setLoading(true)
    wy.extended
      .getCloudMusicList()
      .then((nextSongs) => {
        const superseded = requestId !== loadSequenceRef.current
        if (!mountedRef.current || superseded) {
          log.warn('[网易页面][忽略过期响应]', {
            feature: '云盘',
            requestId,
            durationMs: Date.now() - startedAt,
            reason: mountedRef.current ? 'superseded' : 'unmounted',
          })
          return
        }
        log.info('[网易页面][加载成功]', {
          feature: '云盘',
          requestId,
          durationMs: Date.now() - startedAt,
          nextCount: nextSongs.length,
        })
        setSongs(nextSongs)
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error('[网易页面][加载失败]', {
          feature: '云盘',
          requestId,
          trigger,
          durationMs: Date.now() - startedAt,
          superseded,
          mounted: mountedRef.current,
          error: error instanceof Error ? error.stack || error.message : String(error),
        })
        if (mountedRef.current && !superseded) {
          toast(`云盘加载失败: ${error instanceof Error ? error.message : String(error)}`)
        }
      })
      .finally(() => {
        if (mountedRef.current && requestId === loadSequenceRef.current) setLoading(false)
      })
  }, [])
  useEffect(() => {
    mountedRef.current = true
    load('initial')
    return () => {
      mountedRef.current = false
      log.info('[网易页面][离开]', { feature: '云盘', lastRequestId: loadSequenceRef.current })
    }
  }, [load])
  const upload = useCallback(async () => {
    let selectedFile: FileType | FileType[] | null = null
    try {
      selectedFile = await selectFile({
        mimeTypes: ['audio/*'],
        extTypes: ['mp3', 'flac', 'wav', 'm4a', 'ogg'],
        toPath: TEMP_FILE_PATH,
      })
      if (!selectedFile || Array.isArray(selectedFile)) return
      const file = selectedFile
      const metadata = await readMetadata(file.data).catch(() => null)
      toast('正在处理到网易云盘...', 'long')
      const result = await wy.extended.uploadCloudFile(file.data, file.name, { metadata })
      const successMessage = {
        uploaded: '文件已上传到网易云盘',
        imported: '文件已导入网易云盘',
      }[result.resultType]
      toast(successMessage)
      await unlink(file.data)
      load('mutation')
    } catch (error: unknown) {
      toast(`云盘上传失败: ${error instanceof Error ? error.message : String(error)}`, 'long')
    }
  }, [load])
  const getSongId = (item: unknown) => {
    if (item && typeof item === 'object' && 'meta' in item) {
      const meta = item.meta
      if (meta && typeof meta === 'object' && 'cloudSongId' in meta) {
        const id = meta.cloudSongId
        if (typeof id === 'string' || typeof id === 'number') return String(id)
      }
    }
    return readString(item, 'songId', 'id') || readString(readValue(item, 'simpleSong'), 'id')
  }
  const remove = useCallback(
    (item: LX.Music.MusicInfoOnline) => {
      const id = getSongId(item)
      if (!id) return
      void confirmDialog({ message: '确定删除这条云盘数据吗？', confirmButtonText: '删除' }).then(
        async (confirmed) => {
          if (!confirmed) return
          try {
            await wy.extended.deleteCloudSong(id)
            toast('删除成功')
            load('mutation')
          } catch (error: unknown) {
            toast(`删除失败: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      )
    },
    [load]
  )
  const detail = useCallback(async (item: LX.Music.MusicInfoOnline) => {
    const id = getSongId(item)
    if (!id) return
    try {
      const result = await wy.extended.getCloudDetail([id])
      await confirmDialog({
        title: '云盘详情',
        message: JSON.stringify(result, null, 2),
        confirmButtonText: '关闭',
        cancelButtonText: '关闭',
      })
    } catch (error: unknown) {
      toast(`详情加载失败: ${error instanceof Error ? error.message : String(error)}`)
    }
  }, [])
  const showMenu = useCallback(
    (musicInfo: LX.Music.MusicInfoOnline, index: number, position: Position) => {
      setSelected({ musicInfo, index })
      requestAnimationFrame(() => menuRef.current?.show(position))
    },
    []
  )
  const handleMenuPress = useCallback(
    ({ action }: (typeof menus)[number]) => {
      if (!selected) return
      switch (action) {
        case 'playLater':
          addTempPlayList([{ listId: CLOUD_LIST_ID, musicInfo: selected.musicInfo }])
          toast('已添加到稍后播放')
          break
        case 'add':
          musicAddModalRef.current?.show({
            musicInfo: selected.musicInfo,
            listId: '',
            isMove: false,
          })
          break
        case 'detail':
          void detail(selected.musicInfo)
          break
        case 'remove':
          remove(selected.musicInfo)
          break
      }
    },
    [detail, menus, remove, selected]
  )
  return (
    <View style={styles.page}>
      <View style={styles.cloudToolbar}>
        <Text size={12} color={theme['c-font-label']}>
          {songs.length} 首歌曲
        </Text>
        <TouchableOpacity style={styles.cloudUploadButton} onPress={() => void upload()}>
          <SvgIcon name="local-music" size={16} color={theme['c-primary']} />
          <Text color={theme['c-primary']}>上传音乐</Text>
        </TouchableOpacity>
      </View>
      <ScrollView
        ref={scrollViewRef}
        refreshControl={
          <RefreshControl colors={[theme['c-primary']]} refreshing={loading} onRefresh={load} />
        }
      >
        {songs.map((musicInfo, index) => (
          <View
            key={musicInfo.id}
            onLayout={(e) => {
              rowOffsetsRef.current[index] = e.nativeEvent.layout.y
            }}
          >
            <ListItem
              item={musicInfo}
              index={index}
              onPress={() => void playOnlineList(CLOUD_LIST_ID, songs, index)}
              onLongPress={() => {}}
              onShowMenu={showMenu}
              selectedList={EMPTY_CLOUD_SELECTION}
              rowInfo={CLOUD_ROW_INFO}
              isShowAlbumName={true}
              playingId={playMusicInfo.musicInfo?.id}
              listId={CLOUD_LIST_ID}
              hideLike={true}
            />
          </View>
        ))}
        {!loading && !songs.length ? (
          <Text style={styles.emptyText} color={theme['c-font-label']}>
            暂无云盘歌曲
          </Text>
        ) : null}
      </ScrollView>
      <Menu
        ref={menuRef}
        menus={menus}
        onPress={handleMenuPress}
        presentation="sheet"
        musicInfo={selected?.musicInfo}
      />
      <MusicAddModal ref={musicAddModalRef} />
    </View>
  )
})

export default memo(() => {
  const theme = useTheme()
  const cookie = useSettingValue('common.wy_cookie')
  const uid = useWyUid()
  const playlists = useWySubscribedPlaylists()
  const albums = useWySubscribedAlbums()
  const artists = useWyFollowedArtists()
  const [page, setPage] = useState<Page>('home')
  // 长按播放器定位：需要滚到目标歌曲时把歌曲信息交给子列表
  const [jumpScrollInfo, setJumpScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const pageRef = useRef<Page>(page)
  pageRef.current = page
  const likedPlaylist = useMemo(
    () => playlists.find((item) => item.name.endsWith('喜欢的音乐')),
    [playlists]
  )
  const likedIdRef = useRef<string | null>(null)
  likedIdRef.current = likedPlaylist ? String(likedPlaylist.id) : null
  // 与 QQ / 酷狗一致：歌单按来源分离 —— 自建（我的歌单）/ 收藏（收藏歌单）
  const createdPlaylists = useMemo(
    () => playlists.filter((item) => !isCollectedWyPlaylist(item, uid)),
    [playlists, uid]
  )
  const collectedPlaylists = useMemo(
    () => playlists.filter((item) => isCollectedWyPlaylist(item, uid)),
    [playlists, uid]
  )
  const likedListInfo = useMemo<ListInfoItem | null>(
    () =>
      likedPlaylist
        ? {
            id: String(likedPlaylist.id),
            name: '我喜欢',
            author: '',
            img: likedPlaylist.coverImgUrl,
            play_count: '',
            desc: likedPlaylist.description,
            source: 'wy',
            userId: likedPlaylist.userId,
            total: likedPlaylist.trackCount,
          }
        : null,
    [likedPlaylist]
  )
  const goHome = useCallback(() => {
    // 返回卡片墙时无条件清掉跳转意图与定位信息，避免残留污染下一次跳转
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
    setPlaylistTitle(null)
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'wy') return

    /**
     * @param keepIntent 目标子页是否会自己消费意图。
     *   只有 `PlaylistList`（我的歌单）会；其余子页都是靠 `initialScrollToInfo` 这个 prop
     *   拿信息，所以必须在这里清掉意图，否则它会残留下来，
     *   等用户下次手动进入本页时被误当成一次新的跳转。
     */
    const go = (nextPage: Page, scrollInfo: LX.Music.MusicInfoOnline | null, keepIntent = false) => {
      if (pageRef.current === nextPage) {
        // 已经停在目标子页：子列表会靠 jumpListPosition 事件自己滚过去
        clearJumpIntent()
        return
      }
      setJumpScrollInfo(scrollInfo)
      setPage(nextPage)
      if (!keepIntent) clearJumpIntent()
    }

    const playingMusicInfo = getPlayingMusicInfo() as LX.Music.MusicInfoOnline | null

    if (intent.kind === 'dailyRec') {
      go('daily', playingMusicInfo)
      return
    }
    if (intent.kind === 'personalFm') {
      go('fm', playingMusicInfo)
      return
    }
    if (intent.kind === 'cloud') {
      go('cloud', playingMusicInfo)
      return
    }
    if (intent.kind === 'songlist') {
      const targetId = String(intent.id ?? '')
      if (targetId && likedIdRef.current === targetId) {
        go('liked', playingMusicInfo)
        return
      }
      // 已订阅的网易歌单：交给 MyPlaylist/PlaylistList 打开对应卡片
      go('playlists', null, true)
      return
    }

    // 其余 kind（topCard / userList / search / playHistory）不属于本页
    clearJumpIntent()
  }, [])

  useEffect(() => {
    // 挂载时先消费一次：OnlinePlaylist 在 nav 切换时会卸载重挂本组件，
    // 这正是「切到网易云空间」的时机。
    handleJumpPosition()
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [handleJumpPosition])

  // 手动点卡片进入子页：清掉跳转上下文，避免被上一次的定位信息干扰
  const goPage = useCallback((next: Page) => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage(next)
  }, [])
  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      daily: '每日推荐',
      liked: '我喜欢',
      playlists: '我的歌单',
      collected: '收藏歌单',
      albums: '收藏专辑',
      artists: '收藏歌手',
      fm: '私人 FM',
      newAlbums: '最新专辑',
      cloud: '云盘',
    }
    const title = titles[page]
    log.info('[网易页面][切换]', { page, title: title ?? '网易首页' })
    setPlaylistTitle(title ?? null)
    return () => setPlaylistTitle(null)
  }, [page])
  useEffect(
    () =>
      registerOnlinePlaylistBackHandler('wy-playlist-page', 10, () => {
        if (page === 'home') return false
        goHome()
        return true
      }),
    [goHome, page]
  )
  const fmLoader = useCallback(() => wy.extended.getPersonalFm(), [])
  if (page === 'daily') return <DailyRec initialScrollToInfo={jumpScrollInfo} />
  if (page === 'liked')
    return likedListInfo ? (
      <SonglistDetail info={likedListInfo} onBack={goHome} initialScrollToInfo={jumpScrollInfo} />
    ) : (
      <View style={styles.empty}>
        <Text color={theme['c-font-label']}>暂无“我喜欢”歌单</Text>
      </View>
    )
  if (page === 'playlists') return <PlaylistList mode="created" hiddenPlaylistId={likedPlaylist?.id} />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'albums') return <SubscribedAlbums />
  if (page === 'artists') return <FollowedArtists />
  if (page === 'fm') return <PersonalFmPage initialScrollToInfo={jumpScrollInfo} />
  if (page === 'newAlbums') return <AlbumsPage />
  if (page === 'cloud') return <CloudPage initialScrollToInfo={jumpScrollInfo} />
  const openHeartbeat = () => {
    if (!likedPlaylist) {
      goPage('liked')
      return
    }
    if (uid) void startWyHeartbeat(likedPlaylist.id, uid, String(cookie))
  }
  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent}>
      <PlatformSwitcher active="wy" subtitle={uid ? `账号 ${uid}` : '网易音乐空间'} />
      <View style={styles.grid}>
        <OnlinePlaylistCard
          icon="calendar"
          title="每日推荐"
          count="每日更新"
          onPress={() => goPage('daily')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="我喜欢"
          count={`${likedPlaylist?.trackCount ?? 0} 首`}
          onPress={() => goPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="我的歌单"
          count={`${
            createdPlaylists.filter(
              (item) => !likedPlaylist || String(item.id) !== String(likedPlaylist.id)
            ).length
          } 个`}
          onPress={() => goPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏歌单"
          count={`${collectedPlaylists.length} 个`}
          onPress={() => goPage('collected')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title="心动模式"
          subtitle="智能推荐队列"
          onPress={openHeartbeat}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="收藏专辑"
          count={`${albums.length} 张`}
          onPress={() => goPage('albums')}
        />
        <OnlinePlaylistCard
          icon="artist"
          title="收藏歌手"
          count={`${artists.length} 位`}
          onPress={() => goPage('artists')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title="私人 FM"
          subtitle="个性化推荐"
          onPress={() => goPage('fm')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title="最新专辑"
          subtitle="全部新碟"
          onPress={() => goPage('newAlbums')}
        />
        <OnlinePlaylistCard
          icon="cloud"
          title="云盘"
          subtitle="歌曲、详情、删除、上传"
          onPress={() => goPage('cloud')}
        />
      </View>
    </ScrollView>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 12 },
  scrollContent: { paddingBottom: PLAYER_BAR_SAFE_HEIGHT },
  page: { flex: 1 },
  titleBar: {
    height: 72,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  titleMeta: { marginTop: 3 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cloudToolbar: {
    height: 44,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cloudUploadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { textAlign: 'center', padding: 24 },
})
