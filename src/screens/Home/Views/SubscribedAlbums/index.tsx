import { memo, useState, useCallback, useEffect } from 'react'
import { View, FlatList, RefreshControl, Keyboard } from 'react-native'
import { useWySubscribedAlbums } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { setWySubscribedAlbums } from '@/store/user/action'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import ListItem from './ListItem'
import { useSettingValue } from '@/store/setting/hook'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

export default memo(({ embedded = false }: { embedded?: boolean }) => {
  const subscribedAlbums = useWySubscribedAlbums()
  const [loading, setLoading] = useState(false)
  const theme = useTheme()
  const cookie = useSettingValue('common.wy_cookie') as string
  const bottomSafePadding = useBottomPlayerSafePadding()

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
    if (!subscribedAlbums.length && cookie) {
      onRefresh()
    }
  }, [onRefresh, subscribedAlbums.length, cookie])

  if (!cookie) return null

  return (
    // embedded（内嵌进「我的」页歌单管理区）：外层是页面级 ScrollView，自身不滚动、高度随内容撑开
    <View style={embedded ? undefined : { flex: 1 }}>
      <FlatList
        scrollEnabled={!embedded}
        onScrollBeginDrag={Keyboard.dismiss}
        data={subscribedAlbums}
        key="album-list"
        renderItem={({ item }) => <ListItem item={item} showSubscribeButton={false} />}
        keyExtractor={(item) => String(item.id)}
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

const styles = createStyle({})
