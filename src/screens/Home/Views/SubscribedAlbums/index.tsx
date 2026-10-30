import { memo, useState, useCallback, useEffect } from 'react'
import { View, FlatList, RefreshControl, Keyboard } from 'react-native'
import { useWySubscribedAlbums } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { setWySubscribedAlbums } from '@/store/user/action'
import { toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import ListItem from './ListItem'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

/**
 * 数据出口：把「网易收藏专辑」的取数 / 刷新从视图里抽出来。
 *
 * 为什么要抽（2026-10-30，@画布）：`MyPage` 原来是「页面级 `ScrollView` 套 `FlatList`」，
 * 属于嵌套虚拟化 —— RN 会告警，而纵向虚拟化等于没有生效。改法是页面只留一个纵向 `FlatList`、
 * 外层持有滚动，本视图只**输出行**。所以取数逻辑必须能脱离视图被调用（hook），
 * 行渲染也必须能被外层当成 `renderItem` 用（`SubscribedAlbumRow`）。
 *
 * @returns `enabled` 为 false 时（未登录 / 无 cookie）**不要渲染这一档**：
 *   调用方据此返回空列表，不要拿空数组去顶，否则会出现「有分区标题、没内容」的空壳。
 */
export const useSubscribedAlbumRows = () => {
  const albums = useWySubscribedAlbums()
  const [loading, setLoading] = useState(false)
  const cookie = useSettingValue('common.wy_cookie') as string

  const onRefresh = useCallback(() => {
    if (!cookie) {
      setLoading(false)
      setWySubscribedAlbums([])
      return
    }
    setLoading(true)
    wyApi
      .getAllSubAlbumList()
      .then((albums) => {
        setWySubscribedAlbums(albums)
      })
      .catch((err) => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [cookie])

  useEffect(() => {
    if (!albums.length && cookie) {
      onRefresh()
    }
  }, [onRefresh, albums.length, cookie])

  return { albums, loading, onRefresh, enabled: !!cookie }
}

/** 行组件：外层 `FlatList` 的 `renderItem` 直接用这个，不必知道 ListItem 的按钮开关 */
export const SubscribedAlbumRow = memo(({ item }: { item: any }) => (
  <ListItem item={item} showSubscribeButton={false} />
))

/**
 * 独立整页形态的默认导出。
 *
 * ⚠️ **`embedded` 入参已删除**（2026-10-30）：它原本让本视图「关掉内层滚动假装内嵌」，
 * 而那是嵌套虚拟化的原型（外层 `ScrollView` + 内层 `FlatList`）。改造后 `MyPage` 走
 * `useSubscribedAlbumRows` + `SubscribedAlbumRow` 的行模式，全仓已无 `embedded` 消费点，
 * 留着这套模式只会诱导下一个人再用它。**要在别的页面里内嵌，请用 hook + 行组件，不要用整页视图。**
 */
export default memo(() => {
  const { albums, loading, onRefresh, enabled } = useSubscribedAlbumRows()
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()

  if (!enabled) return null

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        onScrollBeginDrag={Keyboard.dismiss}
        data={albums}
        key="album-list"
        renderItem={({ item }) => <SubscribedAlbumRow item={item} />}
        keyExtractor={(item) => String(item.id)}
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
