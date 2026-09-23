import { memo, useEffect, useState, useCallback } from 'react'
import { RefreshControl, View, FlatList } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import txApi from '@/utils/musicSdk/tx'
import { type ListInfoItem } from '@/store/songlist/state'
import ListItem from '../../MyPlaylist/ListItem'

interface PlaylistInfo {
  id: number
  title: string
  picurl: string
  songnum: number
  listennum: number
  creator_nick: string
}

interface Props {
  onOpenDetail: (playlistInfo: ListInfoItem) => void
}

export default memo(({ onOpenDetail }: Props) => {
  const [playlists, setPlaylists] = useState<PlaylistInfo[]>([])
  const [loading, setLoading] = useState(false)
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const loadPlaylists = useCallback(
    async (refresh = false) => {
      if (!refresh && playlists.length > 0) return
      setLoading(true)
      try {
        const result = await txApi.dailyRec.getRecommendSonglist()
        if (result && result.songlists) {
          setPlaylists(result.songlists)
        }
      } catch (error) {
        toast(t('load_failed'), 'long')
      } finally {
        setLoading(false)
      }
    },
    [playlists.length, t]
  )

  useEffect(() => {
    loadPlaylists()
  }, [loadPlaylists])

  const handleRefresh = () => {
    loadPlaylists(true)
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        onScrollBeginDrag={() => {}}
        data={playlists}
        renderItem={({ item }) => (
          <ListItem
            item={{
              id: item.id,
              name: item.title,
              coverImgUrl: item.picurl,
              trackCount: item.songnum,
              creator: { nickname: item.creator_nick },
              playCount: item.listennum,
              source: 'tx',
            }}
            onPress={onOpenDetail}
          />
        )}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading}
            onRefresh={handleRefresh}
          />
        }
      />
    </View>
  )
})
