import { memo, useState, useCallback, useEffect } from 'react'
import { View, FlatList, RefreshControl } from 'react-native'
import { useTxSubscribedAlbums } from '@/store/user/hook'
import txUserApi from '@/utils/musicSdk/tx/user'
import { setTxSubscribedAlbums } from '@/store/user/action'
import { toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import ListItem from '../SubscribedAlbums/ListItem'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

/**
 * QQ 音乐「收藏专辑」。
 * 与网易的 `../SubscribedAlbums` 对称，但数据源是 tx 的 AlbumFavRead / CgiGetAlbumFavInfo。
 * 列表项复用 `SubscribedAlbums/ListItem`（它本身通用，搜索结果页也在用），
 * 这里传 `showSubscribeButton={true}`：每行右侧一颗爱心，点击直接取消收藏（与网易收藏专辑页一致）。
 *
 * 数据出口抽成 hook 的原因与网易那份相同：`MyPage` 改成页面级 `FlatList` 后，
 * 外层持有滚动、本视图只输出行（解决 ScrollView 套 FlatList 的嵌套虚拟化）。
 */

/**
 * @returns `enabled` 为 false 时（未登录 / 无 cookie）**不要渲染这一档**，
 *   不要用空数组顶一个「有标题没内容」的空壳。
 */
export const useTxSubscribedAlbumRows = () => {
  const albums = useTxSubscribedAlbums()
  const [loading, setLoading] = useState(false)
  const cookie = useSettingValue('common.tx_cookie') as string

  const onRefresh = useCallback(() => {
    if (!cookie) {
      setLoading(false)
      setTxSubscribedAlbums([])
      return
    }
    setLoading(true)
    txUserApi
      .getAllFavAlbums()
      .then((albums) => {
        setTxSubscribedAlbums(albums)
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

/**
 * 行组件。腾讯侧**需要**爱心按钮（`showSubscribeButton`），
 * 这条差异由本组件固定，外层不必再判断 source。
 */
export const TxSubscribedAlbumRow = memo(({ item }: { item: any }) => (
  <ListItem item={item} showSubscribeButton={true} />
))

/**
 * 独立整页形态的默认导出。
 * ⚠️ **`embedded` 入参已删除**（2026-10-30）：全仓已无消费点，而它正是「关滚动假装内嵌」的
 * 嵌套虚拟化原型。要内嵌请用 `useTxSubscribedAlbumRows` + `TxSubscribedAlbumRow` 的行模式。
 */
export default memo(() => {
  const { albums, loading, onRefresh, enabled } = useTxSubscribedAlbumRows()
  const theme = useTheme()
  const bottomSafePadding = useBottomPlayerSafePadding()

  if (!enabled) return null

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={albums}
        key="tx-album-list"
        renderItem={({ item }) => <TxSubscribedAlbumRow item={item} />}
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
