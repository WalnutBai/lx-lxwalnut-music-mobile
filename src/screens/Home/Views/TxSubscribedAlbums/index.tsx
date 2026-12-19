import { refreshPlatformAlbums } from '@/core/platformPlaylists'
import { memo, useState, useCallback } from 'react'
import { View, FlatList, RefreshControl } from 'react-native'
import { useTxSubscribedAlbums } from '@/store/user/hook'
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
    if (!cookie) return
    setLoading(true)
    void refreshPlatformAlbums('tx')
      .catch((err) => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [cookie])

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
