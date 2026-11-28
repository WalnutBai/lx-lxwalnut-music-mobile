import { memo, useState, useCallback, useEffect } from 'react'
import { View, FlatList, RefreshControl, Keyboard } from 'react-native'
import ListItem from './ListItem'
import { useWyFollowedArtists } from '@/store/user/hook.ts'
import wyApi from '@/utils/musicSdk/wy/user'
import wyArtistApi from '@/utils/musicSdk/wy/artist'
import { setWyFollowedArtists } from '@/store/user/action'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useHorizontalMode } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

export const useFollowedArtistRows = () => {
  const followedArtists = useWyFollowedArtists()
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    const pending = followedArtists.filter((a) => typeof a.songNum !== 'number')
    if (!pending.length) return
    let cancelled = false
    const fillSongNums = async () => {
      const songNums = new Map<string, number>()
      for (let i = 0; i < pending.length; i += 3) {
        if (cancelled) return
        await Promise.all(
          pending.slice(i, i + 3).map(async (artist) => {
            const musicSize = await wyArtistApi
              .getDetail(String(artist.id))
              .then((data: any) => data?.artist?.musicSize)
              .catch(() => null)
            if (typeof musicSize === 'number') songNums.set(String(artist.id), musicSize)
          })
        )
      }
      if (cancelled || !songNums.size) return
      setWyFollowedArtists(
        followedArtists.map((a) => {
          const songNum = songNums.get(String(a.id))
          return songNum === undefined ? a : { ...a, songNum }
        })
      )
    }
    void fillSongNums()
    return () => {
      cancelled = true
    }
  }, [followedArtists])

  const onRefresh = useCallback(() => {
    setLoading(true)
    wyApi
      .getAllSublist()
      .then((artists) => {
        const songNumMap = new Map(followedArtists.map((a) => [String(a.id), a.songNum]))
        setWyFollowedArtists(
          artists.map((a) => {
            const songNum = songNumMap.get(String(a.id))
            return songNum === undefined ? a : { ...a, songNum }
          })
        )
      })
      .catch((err) => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [followedArtists])

  return { artists: followedArtists, loading, onRefresh }
}

export const FollowedArtistRow = memo(({ artist }: { artist: any }) => (
  <ListItem artist={artist} showFollowButton />
))

export default memo(() => {
  const { artists, loading, onRefresh } = useFollowedArtistRows()
  const theme = useTheme()
  const isHorizontal = useHorizontalMode()
  const bottomSafePadding = useBottomPlayerSafePadding()

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        onScrollBeginDrag={Keyboard.dismiss}
        data={artists}
        key={isHorizontal ? 'horizontal' : 'vertical'}
        numColumns={isHorizontal ? 2 : 1}
        renderItem={({ item }) => (
          <View style={isHorizontal ? styles.itemWrapper : null}>
            <FollowedArtistRow artist={item} />
          </View>
        )}
        keyExtractor={(item) => String(item.id)}
        columnWrapperStyle={isHorizontal ? styles.columnWrapper : undefined}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={
          <RefreshControl
            colors={[theme['c-primary']]}
            refreshing={loading}
            onRefresh={onRefresh}
          />
        }
      />
    </View>
  )
})

const styles = createStyle({
  columnWrapper: {
    paddingHorizontal: 8,
  },
  itemWrapper: {
    flex: 1,
    maxWidth: '50%',
  },
})
