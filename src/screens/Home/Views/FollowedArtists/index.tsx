import { memo, useEffect, useRef, useState, useCallback } from 'react'
import {View, FlatList, RefreshControl, Keyboard} from 'react-native'
import ListItem from './ListItem'
import { useWyFollowedArtists } from '@/store/user/hook.ts'
import wyApi from '@/utils/musicSdk/wy/user'
import { setWyFollowedArtists } from '@/store/user/action'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useHorizontalMode } from '@/utils/hooks'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const followedArtists = useWyFollowedArtists()
  const [loading, setLoading] = useState(false)
  const theme = useTheme()
  const isHorizontal = useHorizontalMode()
  const forceDoubleRefresh = useSettingValue('list.forceDoubleRefresh')
  const [refreshCount, setRefreshCount] = useState(0)
  const prevLenRef = useRef(0)
  const lastIdRef = useRef('')

  useEffect(() => {
    const prevLen = prevLenRef.current
    prevLenRef.current = followedArtists.length
    if (!forceDoubleRefresh || followedArtists.length === 0 || prevLen === followedArtists.length) return
    const id = String(followedArtists[0].id)
    if (prevLen !== 0 && id === lastIdRef.current) return
    lastIdRef.current = id
    const timer = setTimeout(() => {
      console.warn('[forceDoubleRefresh] FollowedArtists 触发 extraData 刷新', followedArtists.length, '项')
      setRefreshCount(c => c + 1)
    }, 50)
    return () => clearTimeout(timer)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followedArtists])
  const onRefresh = useCallback(() => {
    setLoading(true)
    wyApi.getAllSublist()
      .then(artists => {
        setWyFollowedArtists(artists)
      })
      .catch(err => {
        toast(`刷新失败: ${err.message}`)
      })
      .finally(() => {
        setLoading(false)
      })
  }, [])

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        onScrollBeginDrag={Keyboard.dismiss}
        data={followedArtists}
        extraData={refreshCount}
        key={isHorizontal ? 'horizontal' : 'vertical'}
        numColumns={isHorizontal ? 2 : 1}
        renderItem={({ item }) => (
          <View style={isHorizontal ? styles.itemWrapper : null}>
            <ListItem artist={item} />
          </View>
        )}
        keyExtractor={item => String(item.id)}
        columnWrapperStyle={isHorizontal ? styles.columnWrapper : undefined}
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
