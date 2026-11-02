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
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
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
    initialScrollToInfo?: LX.Music.MusicInfoOnline | null
  }) => {
  const listRef = useRef<OnlineListType>(null)
  const playMusicInfo = usePlayMusicInfo()
  const mountedRef = useRef(true)
  const loadSequenceRef = useRef(0)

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
    listRef.current?.setStatus(trigger === 'initial' ? 'loading' : 'refreshing')
    wy.extended
      .getPersonalFm()
      .then((nextList) => {
        const superseded = requestId !== loadSequenceRef.current
        if (!mountedRef.current || superseded) {
          log.warn(
            `SEARCH fm_load_stale requestId=${requestId} elapsed=${Date.now() - startedAt}ms reason=${mountedRef.current ? 'conflict' : 'cancelled'} action=ignore`
          )
          return
        }
        listRef.current?.setList(nextList)
        listRef.current?.setStatus('idle')
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error(
          `SEARCH fm_load_failed requestId=${requestId} trigger=${trigger} elapsed=${Date.now() - startedAt}ms reason=${error instanceof Error ? error.message : String(error)}`
        )
        if (mountedRef.current && !superseded) {
          listRef.current?.setStatus('error')
          toast(global.i18n.t('fm_load_failed_detail', { message: error instanceof Error ? error.message : String(error) }))
        }
      })
  }, [])

  useEffect(() => {
    mountedRef.current = true
    load('initial')
    return () => {
      mountedRef.current = false
      loadSequenceRef.current++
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
              name: readString(item, 'name') || global.i18n.t('unnamed_album'),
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
          log.warn(
            `SEARCH new_albums_load_stale requestId=${requestId} elapsed=${Date.now() - startedAt}ms reason=${mountedRef.current ? 'conflict' : 'cancelled'} action=ignore`
          )
          return
        }
        setList(nextList)
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error(
          `SEARCH new_albums_load_failed requestId=${requestId} trigger=${trigger} elapsed=${Date.now() - startedAt}ms reason=${error instanceof Error ? error.message : String(error)}`
        )
        if (mountedRef.current && !superseded) {
          toast(global.i18n.t('new_albums_load_failed_detail', { message: error instanceof Error ? error.message : String(error) }))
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
            {global.i18n.t('local_music_empty_albums')}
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
  const scrollViewRef = useRef<ScrollView>(null)
  const rowOffsetsRef = useRef<number[]>([])
  const pendingScrollIdRef = useRef<string | null>(initialScrollToInfo?.id ?? null)
  const [selected, setSelected] = useState<{
    musicInfo: LX.Music.MusicInfoOnline
    index: number
  } | null>(null)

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
      { action: 'playLater', label: global.i18n.t('play_later') },
      { action: 'add', label: global.i18n.t('add_to_playlist') },
      { action: 'detail', label: global.i18n.t('cloud_detail') },
      { action: 'remove', label: global.i18n.t('common_delete') },
    ],
    []
  )
  const load = useCallback((trigger: 'initial' | 'refresh' | 'mutation' = 'refresh') => {
    const requestId = ++loadSequenceRef.current
    const startedAt = Date.now()
    setLoading(true)
    wy.extended
      .getCloudMusicList()
      .then((nextSongs) => {
        const superseded = requestId !== loadSequenceRef.current
        if (!mountedRef.current || superseded) {
          log.warn(
            `SEARCH cloud_list_load_stale requestId=${requestId} elapsed=${Date.now() - startedAt}ms reason=${mountedRef.current ? 'conflict' : 'cancelled'} action=ignore`
          )
          return
        }
        setSongs(nextSongs)
      })
      .catch((error: unknown) => {
        const superseded = requestId !== loadSequenceRef.current
        log.error(
          `SEARCH cloud_list_load_failed requestId=${requestId} trigger=${trigger} elapsed=${Date.now() - startedAt}ms reason=${error instanceof Error ? error.message : String(error)}`
        )
        if (mountedRef.current && !superseded) {
          toast(global.i18n.t('cloud_load_failed_detail', { message: error instanceof Error ? error.message : String(error) }))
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
      toast(global.i18n.t('cloud_transferring'), 'long')
      const result = await wy.extended.uploadCloudFile(file.data, file.name, { metadata })
      const successMessage = {
        uploaded: global.i18n.t('cloud_uploaded'),
        imported: global.i18n.t('cloud_imported'),
      }[result.resultType]
      toast(successMessage)
      await unlink(file.data)
      load('mutation')
    } catch (error: unknown) {
      toast(global.i18n.t('cloud_upload_failed_detail', { message: error instanceof Error ? error.message : String(error) }), 'long')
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
      void confirmDialog({
        message: global.i18n.t('cloud_delete_confirm'),
        confirmButtonText: global.i18n.t('common_delete'),
      }).then(
        async (confirmed) => {
          if (!confirmed) return
          try {
            await wy.extended.deleteCloudSong(id)
            toast(global.i18n.t('delete_success'))
            load('mutation')
          } catch (error: unknown) {
            toast(global.i18n.t('delete_failed_detail', { message: error instanceof Error ? error.message : String(error) }))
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
        title: global.i18n.t('cloud_detail'),
        message: JSON.stringify(result, null, 2),
        confirmButtonText: global.i18n.t('close'),
        cancelButtonText: global.i18n.t('close'),
      })
    } catch (error: unknown) {
      toast(global.i18n.t('cloud_detail_load_failed_detail', { message: error instanceof Error ? error.message : String(error) }))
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
          toast(global.i18n.t('added_to_play_later'))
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
          {global.i18n.t('my_page_count_songs', { num: songs.length })}
        </Text>
        <TouchableOpacity style={styles.cloudUploadButton} onPress={() => void upload()}>
          <SvgIcon name="local-music" size={16} color={theme['c-primary']} />
          <Text color={theme['c-primary']}>{global.i18n.t('upload_music')}</Text>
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
              playingId={playMusicInfo.musicInfo?.id}
              listId={CLOUD_LIST_ID}
              hideLike={true}
            />
          </View>
        ))}
        {!loading && !songs.length ? (
          <Text style={styles.emptyText} color={theme['c-font-label']}>
            {global.i18n.t('cloud_empty_songs')}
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
  const bottomSafePadding = useBottomPlayerSafePadding()
  const cookie = useSettingValue('common.wy_cookie')
  const uid = useWyUid()
  const playlists = useWySubscribedPlaylists()
  const albums = useWySubscribedAlbums()
  const artists = useWyFollowedArtists()
  const [page, setPage] = useState<Page>('home')
  const [jumpScrollInfo, setJumpScrollInfo] = useState<LX.Music.MusicInfoOnline | null>(null)
  const pageRef = useRef<Page>(page)
  pageRef.current = page
  const likedPlaylist = useMemo(
    () => playlists.find((item) => item.name.endsWith('喜欢的音乐')),
    [playlists]
  )
  const likedIdRef = useRef<string | null>(null)
  likedIdRef.current = likedPlaylist ? String(likedPlaylist.id) : null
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
            name: global.i18n.t('my_page_tab_liked'),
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
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage('home')
    setPlaylistTitle(null)
  }, [])

  const handleJumpPosition = useCallback(() => {
    const intent = peekJumpIntent()
    if (!intent || intent.source !== 'wy') return

    const go = (nextPage: Page, scrollInfo: LX.Music.MusicInfoOnline | null, keepIntent = false) => {
      if (pageRef.current === nextPage) {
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
      go('playlists', null, true)
      return
    }

    clearJumpIntent()
  }, [])

  useEffect(() => {
    handleJumpPosition()
    global.app_event.on('jumpListPosition', handleJumpPosition)
    return () => {
      global.app_event.off('jumpListPosition', handleJumpPosition)
    }
  }, [handleJumpPosition])

  const goPage = useCallback((next: Page) => {
    clearJumpIntent()
    setJumpScrollInfo(null)
    setPage(next)
  }, [])
  useEffect(() => {
    const titles: Partial<Record<Page, string>> = {
      daily: global.i18n.t('my_page_card_daily'),
      liked: global.i18n.t('my_page_tab_liked'),
      playlists: global.i18n.t('my_page_card_playlists'),
      collected: global.i18n.t('collect_songlist'),
      albums: global.i18n.t('collect_album'),
      artists: global.i18n.t('collect_artist'),
      fm: global.i18n.t('my_page_card_fm'),
      newAlbums: global.i18n.t('my_page_card_new_albums'),
      cloud: global.i18n.t('nav_drive'),
    }
    const title = titles[page]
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
        <Text color={theme['c-font-label']}>{global.i18n.t('my_playlist_empty_liked')}</Text>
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
    <ScrollView style={styles.container} contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}>
      <PlatformSwitcher
        active="wy"
        subtitle={uid ? global.i18n.t('my_page_username', { uid }) : global.i18n.t('wy_music_space')}
      />
      <View style={styles.grid}>
        <OnlinePlaylistCard
          icon="calendar"
          title={global.i18n.t('my_page_card_daily')}
          count={global.i18n.t('my_page_card_daily_update')}
          onPress={() => goPage('daily')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title={global.i18n.t('my_page_tab_liked')}
          count={global.i18n.t('my_page_count_tracks', { num: likedPlaylist?.trackCount ?? 0 })}
          onPress={() => goPage('liked')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('my_page_card_playlists')}
          count={global.i18n.t('my_page_count_lists', {
            num: createdPlaylists.filter(
              (item) => !likedPlaylist || String(item.id) !== String(likedPlaylist.id)
            ).length,
          })}
          onPress={() => goPage('playlists')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('collect_songlist')}
          count={global.i18n.t('my_page_count_lists', { num: collectedPlaylists.length })}
          onPress={() => goPage('collected')}
        />
        <OnlinePlaylistCard
          icon="heartbeat"
          title={global.i18n.t('play_heartbeat')}
          subtitle={global.i18n.t('my_page_card_heartbeat_sub')}
          onPress={openHeartbeat}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('collect_album')}
          count={global.i18n.t('my_page_count_albums', { num: albums.length })}
          onPress={() => goPage('albums')}
        />
        <OnlinePlaylistCard
          icon="artist"
          title={global.i18n.t('collect_artist')}
          count={global.i18n.t('my_page_count_artists', { num: artists.length })}
          onPress={() => goPage('artists')}
        />
        <OnlinePlaylistCard
          icon="music-list"
          title={global.i18n.t('my_page_card_fm')}
          subtitle={global.i18n.t('my_page_card_fm_sub')}
          onPress={() => goPage('fm')}
        />
        <OnlinePlaylistCard
          icon="album-disc"
          title={global.i18n.t('my_page_card_new_albums')}
          subtitle={global.i18n.t('my_page_card_new_albums_sub')}
          onPress={() => goPage('newAlbums')}
        />
        <OnlinePlaylistCard
          icon="cloud"
          title={global.i18n.t('nav_drive')}
          subtitle={global.i18n.t('my_page_card_cloud_actions')}
          onPress={() => goPage('cloud')}
        />
      </View>
    </ScrollView>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 12 },
  scrollContent: {},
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
