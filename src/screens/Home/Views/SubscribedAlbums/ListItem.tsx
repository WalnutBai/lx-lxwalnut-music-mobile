import { memo, useCallback } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { dateFormat } from '@/utils/common'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import { Icon } from '@/components/common/Icon'
import { useIsWyAlbumSubscribed, useIsTxAlbumSubscribed } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import {
  addWySubscribedAlbum,
  removeWySubscribedAlbum,
  addTxSubscribedAlbum,
  removeTxSubscribedAlbum,
} from '@/store/user/action'
import { formatSingerName } from '@/utils/musicSdk/utils'
import { type SubscribedAlbumInfo } from '@/store/user/state'
import { log } from '@/utils/log'


/**
 * QQ（企鹅）收藏专辑要的是**数字专辑 ID**，而列表项里的 id 在不同来源下可能是 mid：
 * - 收藏专辑页 / 搜索结果：id 是数字
 * - 专辑详情回传：id 是 albumMid
 * 所以统一按「优先 numericAlbumId → 再看 id 是不是数字」取，取不到就不显示爱心（避免点了必失败）。
 */
const getTxAlbumNumericId = (item: any): number | null => {
  for (const value of [item?.numericAlbumId, item?.id]) {
    if (value === null || value === undefined || value === '') continue
    const num = Number(value)
    if (Number.isFinite(num) && num > 0) return num
  }
  return null
}

export default memo(({ item, showSubscribeButton = false }: { item: any, showSubscribeButton?: boolean }) => {
  const theme = useTheme()
  const isTx = item.source === 'tx'
  const txAlbumId = getTxAlbumNumericId(item)
  // hooks 不能条件调用，两个都调，最后按音源取用
  const isWySubscribed = useIsWyAlbumSubscribed(isTx ? undefined : item.id)
  const isTxSubscribed = useIsTxAlbumSubscribed(txAlbumId)
  const isSubscribed = isTx ? isTxSubscribed : isWySubscribed

  const extractMidFromPicUrl = (picUrl: string) => {
    if (!picUrl) return ''
    const match = picUrl.match(/M000([A-Za-z0-9]+)/)
    return match ? match[1] : ''
  }

  const handlePress = () => {
    const albumMid = item.mid || extractMidFromPicUrl(item.picUrl) || String(item.id)
    log.info('[SubscribedAlbums/ListItem] === 点击专辑 ===', {
      albumId: item.id,
      albumMid: albumMid,
      albumName: item.name,
      albumSource: item.source,
      albumSize: item.size,
      albumArtist: item.artists || item.artistName,
      timestamp: new Date().toISOString(),
    })
    const albumInfo = {
      id: String(item.id),
      mid: albumMid,
      name: item.name,
      author: formatSingerName(item.artists ?? [{ name: item.artistName }]),
      img: item.picUrl,
      desc: item.desc,
      source: item.source,
      artists: item.artists,
      picUrl: item.picUrl,
      size: item.size,
      publishTime: item.publishTime,
    }
    log.info('[SubscribedAlbums/ListItem] === 传递的专辑信息 ===', albumInfo)
    navigations.pushAlbumDetailScreen(commonState.componentIds[commonState.componentIds.length - 1]?.id!, albumInfo)
    log.info('[SubscribedAlbums/ListItem] === 跳转请求已发送 ===', {
      albumId: item.id,
      albumMid: albumMid,
      albumSource: item.source,
    })
  }

  const toggleSubscribe = useCallback((event) => {
    event.stopPropagation()
    const newSubState = !isSubscribed

    // QQ（企鹅）专辑：走 AlbumFavWrite / FavAlbum / CancelFavAlbum，入参是数字专辑 ID
    if (isTx) {
      if (!txAlbumId) {
        toast('无法获取该专辑的数字ID，暂不支持收藏')
        return
      }
      txUserApi.favAlbum(txAlbumId, newSubState).then(() => {
        toast(newSubState ? '收藏成功' : '取消收藏成功')
        if (newSubState) {
          addTxSubscribedAlbum({
            id: txAlbumId,
            name: item.name,
            picUrl: item.picUrl,
            artists: item.artists ?? [{ name: item.artistName, id: item.artistId }],
            publishTime: item.publishTime,
            size: item.size,
          })
        } else {
          removeTxSubscribedAlbum(txAlbumId)
        }
      }).catch(err => {
        toast(`操作失败: ${err.message}`)
      })
      return
    }

    wyApi.subAlbum(String(item.id), newSubState).then(() => {
      toast(newSubState ? '收藏成功' : '取消收藏成功')
      if (newSubState) {
        const albumInfoForStore: SubscribedAlbumInfo = {
          id: item.id,
          name: item.name,
          picUrl: item.picUrl,
          artists: item.artists ?? [{ name: item.artistName, id: item.artistId }],
          publishTime: item.publishTime,
          size: item.size,
        }
        addWySubscribedAlbum(albumInfoForStore)
      } else {
        removeWySubscribedAlbum(item.id)
      }
    }).catch(err => {
      toast(`操作失败: ${err.message}`)
    })
  }, [isSubscribed, isTxSubscribed, isTx, txAlbumId, item])

  return (
    <TouchableOpacity style={styles.container} onPress={handlePress}>
      <Image url={item.picUrl} style={styles.artwork} />
      <View style={styles.info}>
        <Text size={16} numberOfLines={1}>{item.name}</Text>
        <Text size={12} color={theme['c-font-label']}>{formatSingerName(item.artists ?? [{ name: item.artistName }])}</Text>
        <Text size={12} color={theme['c-font-label']}>
          {item.size} 首</Text>
      </View>
      {showSubscribeButton && item.source !== 'kg' && (!isTx || txAlbumId != null) && (
        <TouchableOpacity style={styles.subscribeButton} onPress={toggleSubscribe}>
          <Icon name={isSubscribed ? 'love-filled' : 'love'} color={isSubscribed ? theme['c-liked'] : theme['c-font-label']} size={20} />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: {
    height: 100,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 15,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  artwork: {
    width: 80,
    height: 80,
    borderRadius: 8,
  },
  info: {
    flex: 1,
    marginLeft: 15,
    justifyContent: 'center',
  },
  subscribeButton: {
    padding: 10,
  },
})
