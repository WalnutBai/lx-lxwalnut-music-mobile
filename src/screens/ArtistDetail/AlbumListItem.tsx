import { commitPlatformWrite } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import { memo } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'

import { navigations } from '@/navigation'

import { Icon } from '@/components/common/Icon'
import { useIsWyAlbumSubscribed } from '@/store/user/hook'
import wyApi from '@/utils/musicSdk/wy/user'
import { addWySubscribedAlbum, removeWySubscribedAlbum } from '@/store/user/action'
import { type SubscribedAlbumInfo } from '@/store/user/state'
import { scaleSizeH } from '@/utils/pixelRatio'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import RowCard, { ROW_CARD } from '@/components/common/RowCard'
import LocalCover from '@/screens/Home/Views/LocalMusic/components/LocalCover'

const ITEM_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

export default memo(
  ({
    componentId,
    item,
    width,
    viewMode,
  }: {
    componentId: string
    item: any
    width: number
    viewMode: 'grid' | 'list'
  }) => {
    const theme = useTheme()
    const isSubscribed = useIsWyAlbumSubscribed(item.id)

    const handlePress = () => {
      const author = item.artist?.name || item.artistName || ''
      const source = item.source || 'wy'
      const albumId = source === 'tx' ? item.mid || item.id : item.id

      const albumInfo = {
        id: albumId,
        mid: item.mid || item.id,
        name: item.name,
        author,
        img: item.picUrl,
        play_count: '',
        desc: item.briefDesc,
        source,
        artists: item.artists,
        picUrl: item.picUrl,
        size: item.size,
        publishTime: item.publishTime,
      }
      navigations.pushAlbumDetailScreen(componentId, albumInfo)
    }

    const toggleSubscribe = (event: any) => {
      event.stopPropagation()
      if (!item.id) return
      const newSubState = !isSubscribed
      const account = capturePlaylistAccount('wy')
      wyApi
        .subAlbum(String(item.id), newSubState, account)
        .then(() => {
          if (!commitPlatformWrite(account, 'albums')) return
          toast(newSubState ? '收藏成功' : '取消收藏成功')
          if (newSubState) {
            const albumInfoForStore: SubscribedAlbumInfo = {
              id: item.id,
              name: item.name,
              picUrl: item.picUrl,
              artists: item.artists,
              publishTime: item.publishTime,
              size: item.size,
            }
            addWySubscribedAlbum(albumInfoForStore)
          } else {
            removeWySubscribedAlbum(item.id)
          }
        })
        .catch((err) => {
          if (isCurrentPlaylistAccount(account)) toast(`操作失败: ${err.message}`)
        })
    }

    if (viewMode === 'list') {
      return (
        <View
          style={{
            width,
            height: ITEM_HEIGHT + ROW_CARD.gap,
            paddingHorizontal: ROW_CARD.insetX,
            paddingVertical: ROW_CARD.gap / 2,
          }}
        >
          <RowCard>
            <TouchableOpacity style={listStyles.container} onPress={handlePress}>
              <View style={listStyles.coverCol}>
                {item.source === 'local' ? (
                  <LocalCover uri={item.picUrl} path={item.path} size={52} />
                ) : (
                  <Image url={item.picUrl} style={listStyles.artwork} />
                )}
              </View>
              <View style={listStyles.info}>
                <Text style={listStyles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={listStyles.metaRow}>
                  <Text size={11} color={theme['c-font-label']}>
                    {item.size} 首
                  </Text>
                </View>
              </View>
              {item.source === 'wy' && (
                <TouchableOpacity style={listStyles.likeButton} onPress={toggleSubscribe}>
                  <Icon
                    name={isSubscribed ? 'love-filled' : 'love'}
                    color={isSubscribed ? theme['c-liked'] : theme['c-font-label']}
                    size={16}
                  />
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          </RowCard>
        </View>
      )
    }

    const innerWidth = width - ROW_CARD.gap * 2 - 12
    return (
      <View style={{ width, paddingHorizontal: ROW_CARD.gap / 2, marginBottom: ROW_CARD.gap }}>
        <RowCard style={gridStyles.card}>
          <TouchableOpacity onPress={handlePress}>
            {item.source === 'local' ? (
              <View style={{ marginBottom: 8 }}>
                <LocalCover uri={item.picUrl} path={item.path} size={innerWidth} />
              </View>
            ) : (
              <Image
                url={item.picUrl}
                style={{ ...gridStyles.artwork, width: innerWidth, height: innerWidth }}
              />
            )}
            <Text style={gridStyles.name} numberOfLines={1}>
              {item.name}
            </Text>
            <View style={gridStyles.metaContainer}>
              <View style={gridStyles.metaTextContainer}>
                <Text style={gridStyles.time} size={10} color={theme['c-font-label']}>
                  {item.size} 首
                </Text>
              </View>
              {item.source === 'wy' && (
                <TouchableOpacity style={gridStyles.likeButton} onPress={toggleSubscribe}>
                  <Icon
                    name={isSubscribed ? 'love-filled' : 'love'}
                    color={isSubscribed ? theme['c-liked'] : theme['c-font-label']}
                    size={18}
                  />
                </TouchableOpacity>
              )}
            </View>
          </TouchableOpacity>
        </RowCard>
      </View>
    )
  }
)

const gridStyles = createStyle({
  card: {
    padding: 6,
  },
  artwork: {
    borderRadius: 6,
    marginBottom: 8,
  },
  name: {
    fontSize: 12,
  },
  metaContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  metaTextContainer: {
    flexDirection: 'column',
  },
  time: {},
  trackCount: {
    marginTop: 2,
  },
  likeButton: {
    padding: 5,
  },
})

const listStyles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 2,
  },
  coverCol: {
    width: 70,
    alignItems: 'center',
    justifyContent: 'center',
  },
  artwork: {
    width: 52,
    height: 52,
    borderRadius: 4,
  },
  info: {
    flex: 1,
    justifyContent: 'center',
    paddingLeft: 2,
    paddingRight: 2,
  },
  name: {
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  likeButton: {
    height: '80%',
    paddingHorizontal: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
