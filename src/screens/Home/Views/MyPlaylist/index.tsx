import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
  BackHandler,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Image from '@/components/common/Image'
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
import { setNavActiveId } from '@/core/common'
import { playOnlineList } from '@/core/list'
import SonglistDetail from '../../../SonglistDetail'
import FollowedArtists from '../FollowedArtists'
import SubscribedAlbums from '../SubscribedAlbums'
import AlbumListItem from '../SubscribedAlbums/ListItem'
import PlaylistList from './PlaylistList'
import { startWyHeartbeat } from './heartbeat'
import wy from '@/utils/musicSdk/wy'
import { confirmDialog, TEMP_FILE_PATH, toast } from '@/utils/tools'
import { hash, selectFile, unlink } from '@/utils/fs'
import type { FileType } from 'react-native-file-system'

type Page = 'home' | 'liked' | 'playlists' | 'albums' | 'artists' | 'fm' | 'newAlbums' | 'cloud'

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

const Card = memo(
  ({
    icon,
    title,
    count,
    subtitle,
    onPress,
  }: {
    icon: string
    title: string
    count?: string
    subtitle?: string
    onPress: () => void
  }) => {
    const theme = useTheme()
    return (
      <TouchableOpacity
        style={[
          styles.card,
          {
            borderColor: theme['c-border-background'],
            backgroundColor: theme['c-primary-light-400-alpha-600'],
          },
        ]}
        onPress={onPress}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel={title}
      >
        <View>
          <SvgIcon
            name={icon === 'cloud' ? 'onedrive' : icon}
            size={24}
            color={theme['c-primary']}
          />
        </View>
        <Text size={16} style={styles.boldText} numberOfLines={1}>
          {title}
        </Text>
        {count ? (
          <Text size={13} color={theme['c-font-label']} style={styles.cardMeta}>
            {count}
          </Text>
        ) : null}
        {subtitle ? (
          <Text size={13} color={theme['c-font-label']} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </TouchableOpacity>
    )
  }
)

const Header = ({ title, onBack }: { title: string; onBack: () => void }) => {
  const theme = useTheme()
  return (
    <View style={styles.header}>
      <TouchableOpacity onPress={onBack} accessibilityRole="button" accessibilityLabel="返回">
        <Icon name="chevron-left" size={24} color={theme['c-font']} />
      </TouchableOpacity>
      <Text size={19} style={styles.boldText}>
        {title}
      </Text>
      <View style={styles.headerSpacer} />
    </View>
  )
}

const MusicPage = memo(
  ({
    title,
    loader,
    onBack,
  }: {
    title: string
    loader: () => Promise<LX.Music.MusicInfoOnline[]>
    onBack: () => void
  }) => {
    const theme = useTheme()
    const [list, setList] = useState<LX.Music.MusicInfoOnline[]>([])
    const [loading, setLoading] = useState(false)
    const load = useCallback(() => {
      setLoading(true)
      loader()
        .then(setList)
        .catch((error: unknown) =>
          toast(`${title}加载失败: ${error instanceof Error ? error.message : String(error)}`)
        )
        .finally(() => setLoading(false))
    }, [loader, title])
    useEffect(load, [load])
    return (
      <View style={styles.page}>
        <Header title={title} onBack={onBack} />
        <ScrollView
          refreshControl={
            <RefreshControl colors={[theme['c-primary']]} refreshing={loading} onRefresh={load} />
          }
        >
          {list.map((item, index) => (
            <TouchableOpacity
              key={`${item.id}_${index}`}
              style={styles.row}
              onPress={() => void playOnlineList(`wy_${title}`, list, index)}
            >
              <Image url={item.meta.picUrl} style={styles.cover} />
              <View style={styles.rowInfo}>
                <Text numberOfLines={1}>{item.name}</Text>
                <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
                  {item.singer}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
          {!loading && !list.length ? (
            <Text style={styles.emptyText} color={theme['c-font-label']}>
              暂无内容
            </Text>
          ) : null}
        </ScrollView>
      </View>
    )
  }
)

const AlbumsPage = memo(({ onBack }: { onBack: () => void }) => {
  const theme = useTheme()
  const [list, setList] = useState<AlbumItem[]>([])
  const [loading, setLoading] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    wy.extended
      .getNewAlbums()
      .then((result: { list?: unknown[] }) => {
        setList(
          readList(result.list)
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
        )
      })
      .catch((error: unknown) =>
        toast(`最新专辑加载失败: ${error instanceof Error ? error.message : String(error)}`)
      )
      .finally(() => setLoading(false))
  }, [])

  useEffect(load, [load])

  return (
    <View style={styles.page}>
      <Header title="最新专辑" onBack={onBack} />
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

const CloudPage = memo(({ onBack }: { onBack: () => void }) => {
  const theme = useTheme()
  const [songs, setSongs] = useState<unknown[]>([])
  const [loading, setLoading] = useState(false)
  const load = useCallback(() => {
    setLoading(true)
    wy.extended
      .getCloudSongs()
      .then((body: unknown) => setSongs(readList(readValue(body, 'data'), ['list'])))
      .catch((error: unknown) =>
        toast(`云盘加载失败: ${error instanceof Error ? error.message : String(error)}`)
      )
      .finally(() => setLoading(false))
  }, [])
  useEffect(load, [load])
  const upload = useCallback(async () => {
    let selected: FileType | FileType[] | null = null
    try {
      selected = await selectFile({
        mimeTypes: ['audio/*'],
        extTypes: ['mp3', 'flac', 'wav', 'm4a', 'ogg'],
        toPath: TEMP_FILE_PATH,
      })
      if (!selected || Array.isArray(selected)) return
      const file = selected
      const fileMd5 = await hash(file.data, 'md5')
      toast('正在上传到网易云盘...', 'long')
      await wy.extended.uploadCloudFile(file.data, file.name, file.size, fileMd5)
      toast('云盘上传成功')
      await unlink(file.data)
      load()
    } catch (error: unknown) {
      toast(`云盘上传失败: ${error instanceof Error ? error.message : String(error)}`, 'long')
    }
  }, [load])
  const getSongId = (item: unknown) =>
    readString(item, 'songId', 'id') || readString(readValue(item, 'simpleSong'), 'id')
  const remove = useCallback(
    (item: unknown) => {
      const id = getSongId(item)
      if (!id) return
      void confirmDialog({ message: '确定删除这条云盘数据吗？', confirmButtonText: '删除' }).then(
        async (confirmed) => {
          if (!confirmed) return
          try {
            await wy.extended.deleteCloudSong(id)
            toast('删除成功')
            load()
          } catch (error: unknown) {
            toast(`删除失败: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
      )
    },
    [load]
  )
  const detail = useCallback(async (item: unknown) => {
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
  return (
    <View style={styles.page}>
      <Header title="网易云盘" onBack={onBack} />
      <TouchableOpacity
        style={[styles.uploadButton, { backgroundColor: theme['c-primary'] }]}
        onPress={() => void upload()}
      >
        <Text color={theme['c-primary-font']}>上传音乐到云盘</Text>
      </TouchableOpacity>
      <ScrollView
        refreshControl={
          <RefreshControl colors={[theme['c-primary']]} refreshing={loading} onRefresh={load} />
        }
      >
        {songs.map((item, index) => {
          const simpleSong = readValue(item, 'simpleSong')
          const id = getSongId(item) || String(index)
          const name =
            readString(simpleSong, 'name') ||
            readString(item, 'fileName', 'songName') ||
            '未命名歌曲'
          return (
            <View key={id} style={styles.row}>
              <View style={styles.rowInfo}>
                <Text numberOfLines={1}>{name}</Text>
                <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
                  {readString(item, 'fileName')}
                </Text>
              </View>
              <TouchableOpacity style={styles.action} onPress={() => void detail(item)}>
                <Text size={12}>详情</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.action} onPress={() => remove(item)}>
                <Text size={12} color={theme['c-liked']}>
                  删除
                </Text>
              </TouchableOpacity>
            </View>
          )
        })}
        {!loading && !songs.length ? (
          <Text style={styles.emptyText} color={theme['c-font-label']}>
            暂无云盘歌曲
          </Text>
        ) : null}
      </ScrollView>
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
  const likedPlaylist = useMemo(
    () => playlists.find((item) => item.name.endsWith('喜欢的音乐')),
    [playlists]
  )
  const customPlaylists = useMemo(
    () =>
      playlists.filter((item) => !likedPlaylist || String(item.id) !== String(likedPlaylist.id)),
    [likedPlaylist, playlists]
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
  const goHome = useCallback(() => setPage('home'), [])
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'home') return false
      setPage('home')
      return true
    })
    return () => subscription.remove()
  }, [page])
  const fmLoader = useCallback(() => wy.extended.getPersonalFm(), [])
  if (!cookie) return null
  if (page === 'liked')
    return likedListInfo ? (
      <SonglistDetail info={likedListInfo} onBack={goHome} initialScrollToInfo={null} />
    ) : (
      <View style={styles.empty}>
        <Text color={theme['c-font-label']}>暂无“我喜欢”歌单</Text>
      </View>
    )
  if (page === 'playlists') return <PlaylistList hiddenPlaylistId={likedPlaylist?.id} />
  if (page === 'albums') return <SubscribedAlbums />
  if (page === 'artists') return <FollowedArtists />
  if (page === 'fm') return <MusicPage title="私人 FM" loader={fmLoader} onBack={goHome} />
  if (page === 'newAlbums') return <AlbumsPage onBack={goHome} />
  if (page === 'cloud') return <CloudPage onBack={goHome} />
  const openHeartbeat = () => {
    if (!likedPlaylist) {
      setPage('liked')
      return
    }
    if (uid) void startWyHeartbeat(likedPlaylist.id, uid, String(cookie))
  }
  return (
    <ScrollView style={styles.container}>
      <View style={styles.titleBar}>
        <View>
          <Text size={20} style={styles.boldText}>
            网易云
          </Text>
          <Text size={13} color={theme['c-font-label']} style={styles.titleMeta}>
            {uid ? `账号 ${uid}` : '网易音乐空间'}
          </Text>
        </View>
        <SvgIcon name="music-list" size={28} color={theme['c-primary']} />
      </View>
      <View style={styles.grid}>
        <Card
          icon="calendar"
          title="每日推荐"
          count="每日更新"
          onPress={() => setNavActiveId('nav_daily_rec')}
        />
        <Card icon="heartbeat" title="心动模式" subtitle="智能推荐队列" onPress={openHeartbeat} />
        <Card
          icon="love-filled"
          title="我喜欢"
          count={`${likedPlaylist?.trackCount ?? 0} 首`}
          onPress={() => setPage('liked')}
        />
        <Card
          icon="music-list"
          title="我的歌单"
          count={`${customPlaylists.length} 个`}
          onPress={() => setPage('playlists')}
        />
        <Card
          icon="album-disc"
          title="收藏专辑"
          count={`${albums.length} 张`}
          onPress={() => setPage('albums')}
        />
        <Card
          icon="artist"
          title="收藏歌手"
          count={`${artists.length} 位`}
          onPress={() => setPage('artists')}
        />
        <Card
          icon="music-list"
          title="私人 FM"
          subtitle="个性化推荐"
          onPress={() => setPage('fm')}
        />
        <Card
          icon="album-disc"
          title="最新专辑"
          subtitle="全部新碟"
          onPress={() => setPage('newAlbums')}
        />
        <Card
          icon="cloud"
          title="云盘"
          subtitle="歌曲、详情、删除、上传"
          onPress={() => setPage('cloud')}
        />
      </View>
    </ScrollView>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 12 },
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
  card: {
    width: '48%',
    minHeight: 112,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  cardMeta: { marginTop: 5 },
  header: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
  },
  headerSpacer: { width: 24 },
  row: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.22)',
  },
  cover: { width: 48, height: 48, borderRadius: 6, marginRight: 10 },
  rowInfo: { flex: 1 },
  uploadButton: { margin: 12, padding: 12, borderRadius: 8, alignItems: 'center' },
  action: { paddingHorizontal: 10, paddingVertical: 8 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyText: { textAlign: 'center', padding: 24 },
  boldText: { fontWeight: '600' },
})
