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

/**
 * 网易「收藏歌手」。
 *
 * 数据出口抽成 hook 的原因与收藏专辑那两份相同：`MyPage` 改成页面级 `FlatList` 后，
 * 外层持有滚动、本视图只输出行（解决 ScrollView 套 FlatList 的嵌套虚拟化）。
 *
 * 两段逻辑必须跟数据一起搬进 hook，否则外层拿到的列表会缺字段：
 * 1. **歌曲数补拉**：网易 `artist/sublist` 只返回 `albumSize` / `mvSize`，没有歌曲数
 *    （实测 2026-09-19，明文 `/api/` 与 `/weapi/` 两种形式一致）。歌曲数只有歌手详情
 *    `artist/head/info/get` 才拿得到且不支持批量 ⇒ 打开后按需补拉：每批 3 个并发、失败静默跳过。
 *    放在这里而不是启动流程：收藏了几百个歌手就会在启动时打出几百个请求。
 * 2. **刷新时保留已补好的歌曲数**：否则下拉一次「歌曲」列会先归零、再被补拉慢慢填回来。
 */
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
        // 原始数据同样没有歌曲数：把已有补全结果按 id 合并回去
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

/**
 * 行组件。**列数不在这里**：横屏两列由外层 `FlatList` 的 `numColumns` 决定
 * （外层还要自己给 `columnWrapperStyle`），否则同一份行在两个容器里宽度会打架。
 */
export const FollowedArtistRow = memo(({ artist }: { artist: any }) => (
  <ListItem artist={artist} />
))

/**
 * 独立整页形态的默认导出。
 * ⚠️ **`embedded` 入参已删除**（2026-10-30）：全仓已无消费点，而它正是「关滚动假装内嵌」的
 * 嵌套虚拟化原型。要内嵌请用 `useFollowedArtistRows` + `FollowedArtistRow` 的行模式。
 */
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
