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
 * QQ 音乐「收藏专辑」列表。
 * 与网易的 ../SubscribedAlbums 对称，但数据源是 tx 的 AlbumFavRead / CgiGetAlbumFavInfo。
 * 列表项复用 SubscribedAlbums/ListItem（它本身是通用的，搜索结果页也在用），
 * 这里传 showSubscribeButton={true}：每行右侧一颗爱心，点击直接取消收藏（与网易收藏专辑页一致）。
 */
export default memo(() => {
  const subscribedAlbums = useTxSubscribedAlbums()
  const [loading, setLoading] = useState(false)
  const theme = useTheme()
  const cookie = useSettingValue('common.tx_cookie') as string
  const bottomSafePadding = useBottomPlayerSafePadding()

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
    if (!subscribedAlbums.length && cookie) {
      onRefresh()
    }
  }, [onRefresh, subscribedAlbums.length, cookie])

  if (!cookie) return null

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={subscribedAlbums}
        key="tx-album-list"
        renderItem={({ item }) => <ListItem item={item} showSubscribeButton={true} />}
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
