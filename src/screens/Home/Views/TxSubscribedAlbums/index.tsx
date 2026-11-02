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

export const TxSubscribedAlbumRow = memo(({ item }: { item: any }) => (
  <ListItem item={item} showSubscribeButton={true} />
))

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
