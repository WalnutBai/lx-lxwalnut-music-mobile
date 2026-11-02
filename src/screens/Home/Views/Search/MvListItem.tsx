import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { scaleSizeH } from '@/utils/pixelRatio'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { createStyle, toast } from '@/utils/tools'
import { formatPlayTime } from '@/utils/common'
import { useTheme } from '@/store/theme/hook'
import { openMv, type MvPlatform } from '@/core/mv'

type MvItem = LX.MvSearchResult['list'][number]

export default memo(({ item }: { item: MvItem }) => {
  const theme = useTheme()
  const rawDuration = Number(item.duration)
  const duration =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? formatPlayTime(rawDuration > 36000 ? rawDuration / 1000 : rawDuration)
      : typeof item.duration === 'string' && item.duration.includes(':')
        ? item.duration
        : ''

  const handlePress = () => {
    const platform: MvPlatform | null =
      item.source === 'wy' || item.source === 'tx' || item.source === 'kg' ? item.source : null
    if (!platform) {
      toast('该平台暂不支持 MV 播放')
      return
    }
    const id = String(
      platform === 'kg'
        ? item.mixSongId || item.songId || item.id
        : item.vid || item.videoId || item.id
    )
    void openMv(
      {
        platform,
        id,
        songName: item.name,
        singerName: item.singer,
      },
      { title: item.name, artist: item.singer }
    )
  }

  return (
    <TouchableOpacity style={styles.container} onPress={handlePress}>
      <View style={styles.coverContainer}>
        {item.picUrl ? (
          <Image url={item.picUrl} style={styles.cover} />
        ) : (
          <View style={[styles.cover, styles.placeholder]}>
            <Icon name="album" size={24} color={theme['c-font-label']} />
          </View>
        )}
      </View>
      <View style={styles.info}>
        <Text size={14} numberOfLines={1}>
          {item.name}
        </Text>
        <Text size={11} color={theme['c-font-label']} numberOfLines={1}>
          {item.singer || '未知歌手'}
        </Text>
      </View>
      {duration ? (
        <Text style={styles.duration} size={11} color={theme['c-500']} numberOfLines={1}>
          {duration}
        </Text>
      ) : null}
      <View style={styles.playButton}>
        <Icon name="play" size={18} color={theme['c-350']} />
      </View>
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: {
    height: scaleSizeH(LIST_ITEM_HEIGHT),
    flexDirection: 'row',
    alignItems: 'center',
  },
  coverContainer: {
    width: 70,
    justifyContent: 'center',
    alignItems: 'center',
    paddingLeft: 5,
    paddingRight: 5,
  },
  cover: { width: 52, height: 52, borderRadius: 4 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: 2,
    paddingRight: 2,
  },
  duration: {
    flexGrow: 0,
    flexShrink: 0,
    marginLeft: 8,
  },
  playButton: {
    width: 46,
    height: '80%',
    justifyContent: 'center',
    alignItems: 'center',
  },
})
