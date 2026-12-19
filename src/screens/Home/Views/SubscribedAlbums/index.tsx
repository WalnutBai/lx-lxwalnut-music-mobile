import { refreshPlatformAlbums } from '@/core/platformPlaylists'
import { memo, useState, useCallback } from 'react'
import { View, FlatList, RefreshControl, Keyboard } from 'react-native'
import { useWySubscribedAlbums } from '@/store/user/hook'
import { toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import ListItem from './ListItem'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

export const useSubscribedAlbumRows = () => {
  const albums = useWySubscribedAlbums()
  const [loading, setLoading] = useState(false)
  const cookie = useSettingValue('common.wy_cookie') as string

  const onRefresh = useCallback(() => {
    if (!cookie) return
    setLoading(true)
    void refreshPlatformAlbums('wy')
      .catch((err) => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [cookie])

  return { albums, loading, onRefresh, enabled: !!cookie }
}

export const SubscribedAlbumRow = memo(({ item }: { item: any }) => (
  <ListItem item={item} showSubscribeButton={false} />
))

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
