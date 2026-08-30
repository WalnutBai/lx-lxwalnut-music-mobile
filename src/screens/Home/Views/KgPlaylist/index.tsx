import { memo, useCallback, useEffect, useState } from 'react'
import { BackHandler, StyleSheet, TouchableOpacity, View } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useKgSubscribedPlaylists } from '@/store/user/hook'
import KgDailyRec from '../KgDailyRec'
import RecSongs from '../KgDailyRec/RecSongs'
import SonglistDetail from '../../../SonglistDetail'
import PlaylistList from './PlaylistList'

type Page = 'home' | 'playlists' | 'collected' | 'liked' | 'daily' | 'newSongs'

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
        <View style={styles.cardTop}>
          <SvgIcon name={icon} size={24} color={theme['c-primary']} />
          <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
        </View>
        <Text size={16} weight="600" numberOfLines={1}>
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

export default memo(() => {
  const theme = useTheme()
  const cookie = useSettingValue('common.kg_cookie') as string
  const playlists = useKgSubscribedPlaylists()
  const [page, setPage] = useState<Page>('home')

  const goHome = useCallback(() => setPage('home'), [])
  useEffect(() => {
    const onBackPress = () => {
      if (page === 'home') return false
      setPage('home')
      return true
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress)
    return () => subscription.remove()
  }, [page])

  if (!cookie) return null
  if (page === 'playlists') return <PlaylistList mode="created" />
  if (page === 'collected') return <PlaylistList mode="collected" />
  if (page === 'daily') return <KgDailyRec />
  if (page === 'newSongs') return <RecSongs type="everyday" />

  const createdPlaylists = playlists.filter((item) => !item.isCollected)
  const favorites = createdPlaylists[0]
  const otherCount = Math.max(createdPlaylists.length - (favorites ? 1 : 0), 0)
  const favoritesInfo = favorites
    ? {
        id: String(favorites.id),
        listid: favorites.listid,
        name: favorites.name,
        author: '',
        img: favorites.cover,
        play_count: 0,
        desc: favorites.desc,
        source: 'kg' as const,
        userId: '',
        total: favorites.songCount,
        isFavorites: true,
      }
    : null

  if (page === 'liked') {
    return favoritesInfo ? <SonglistDetail info={favoritesInfo} onBack={goHome} /> : null
  }

  return (
    <View style={styles.container}>
      <View style={styles.titleBar}>
        <View>
          <Text size={20} weight="600">
            酷狗音乐
          </Text>
          <Text size={13} color={theme['c-font-label']} style={styles.titleMeta}>
            酷狗音乐空间
          </Text>
        </View>
        <SvgIcon name="music-list" size={28} color={theme['c-primary']} />
      </View>
      <View style={styles.grid}>
        <Card icon="calendar" title="每日推荐" count="每日更新" onPress={() => setPage('daily')} />
        <Card icon="music-list" title="新歌速递" count="每日更新" onPress={() => setPage('newSongs')} />
        <Card
          icon="heartbeat"
          title="我喜欢"
          count={`${favorites?.songCount ?? 0} 首`}
          onPress={() => setPage('liked')}
        />
        <Card
          icon="music-list"
          title="我的歌单"
          count={`${otherCount} 个`}
          onPress={() => setPage('playlists')}
        />
        <Card
          icon="album-disc"
          title="收藏歌单"
          count={`${playlists.filter((item) => item.isCollected).length} 个`}
          subtitle="查看收藏内容"
          onPress={() => setPage('collected')}
        />
      </View>
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 12 },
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
})

