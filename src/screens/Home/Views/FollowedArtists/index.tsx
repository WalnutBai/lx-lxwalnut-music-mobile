import { memo, useState, useCallback, useEffect } from 'react'
import {View, FlatList, RefreshControl, Keyboard} from 'react-native'
import ListItem from './ListItem'
import { useWyFollowedArtists } from '@/store/user/hook.ts'
import wyApi from '@/utils/musicSdk/wy/user'
import wyArtistApi from '@/utils/musicSdk/wy/artist'
import { setWyFollowedArtists } from '@/store/user/action'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useHorizontalMode } from '@/utils/hooks'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

export default memo(({ embedded = false }: { embedded?: boolean }) => {
  const followedArtists = useWyFollowedArtists()
  const [loading, setLoading] = useState(false)
  const theme = useTheme()
  const isHorizontal = useHorizontalMode()
  const bottomSafePadding = useBottomPlayerSafePadding()
  /*
    网易「收藏歌手」接口（artist/sublist）只返回专辑数（albumSize）和 MV 数（mvSize），
    全文没有歌曲数字段 → 列表里的「歌曲」恒为 0（实测 2026-09-19，明文 /api/ 与 /weapi/ 两种形式一致）。
    歌曲数只有歌手详情接口（artist/head/info/get → artist.musicSize）才拿得到，且不支持批量，
    所以这里在页面打开后按需逐个补拉：每批 3 个并发、失败静默跳过，结果写回 store 后不再重复请求。
    放在页面而不是放进 getAllSublist / 启动流程：启动时收藏了几百个歌手就会打出几百个请求。
  */
  useEffect(() => {
    const pending = followedArtists.filter(a => typeof a.songNum !== 'number')
    if (!pending.length) return
    let cancelled = false
    const fillSongNums = async () => {
      const songNums = new Map<string, number>()
      for (let i = 0; i < pending.length; i += 3) {
        if (cancelled) return
        await Promise.all(pending.slice(i, i + 3).map(async (artist) => {
          const musicSize = await wyArtistApi.getDetail(String(artist.id))
            .then((data: any) => data?.artist?.musicSize)
            .catch(() => null)
          if (typeof musicSize === 'number') songNums.set(String(artist.id), musicSize)
        }))
      }
      if (cancelled || !songNums.size) return
      setWyFollowedArtists(followedArtists.map(a => {
        const songNum = songNums.get(String(a.id))
        return songNum === undefined ? a : { ...a, songNum }
      }))
    }
    void fillSongNums()
    return () => { cancelled = true }
  }, [followedArtists])
  const onRefresh = useCallback(() => {
    setLoading(true)
    wyApi.getAllSublist()
      .then(artists => {
        // 刷新拿回的原始数据同样没有歌曲数，把已有的补全结果按 id 合并回去，
        // 否则下拉一次「歌曲」会先消失、再被上面的补全逻辑慢慢填回来。
        const songNumMap = new Map(followedArtists.map(a => [String(a.id), a.songNum]))
        setWyFollowedArtists(artists.map(a => {
          const songNum = songNumMap.get(String(a.id))
          return songNum === undefined ? a : { ...a, songNum }
        }))
      })
      .catch(err => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [followedArtists])

  return (
    // embedded（内嵌进「我的」页歌单管理区）：外层是页面级 ScrollView，自身不滚动、高度随内容撑开
    <View style={embedded ? undefined : { flex: 1 }}>
      <FlatList
        scrollEnabled={!embedded}
        onScrollBeginDrag={Keyboard.dismiss}
        data={followedArtists}
        key={isHorizontal ? 'horizontal' : 'vertical'}
        numColumns={isHorizontal ? 2 : 1}
        renderItem={({ item }) => (
          <View style={isHorizontal ? styles.itemWrapper : null}>
            <ListItem artist={item} />
          </View>
        )}
        keyExtractor={item => String(item.id)}
        columnWrapperStyle={isHorizontal ? styles.columnWrapper : undefined}
        contentContainerStyle={{ paddingBottom: bottomSafePadding }}
        refreshControl={
          embedded ? undefined : (
            <RefreshControl
              colors={[theme['c-primary']]}
              refreshing={loading}
              onRefresh={onRefresh}
            />
          )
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
