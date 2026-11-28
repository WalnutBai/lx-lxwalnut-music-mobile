import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import { LIST_ITEM_HEIGHT } from '@/config/constant'
import { scaleSizeH } from '@/utils/pixelRatio'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import RowCard, { ROW_CARD } from '@/components/common/RowCard'
import { createStyle, toast } from '@/utils/tools'
import { formatPlayTime } from '@/utils/common'
import { useTheme } from '@/store/theme/hook'
import { openMv, type MvPlatform } from '@/core/mv'

type MvItem = LX.MvSearchResult['list'][number]

const ROW_HEIGHT = scaleSizeH(LIST_ITEM_HEIGHT)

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
    <View
      style={{
        height: ROW_HEIGHT + ROW_CARD.gap,
        paddingHorizontal: ROW_CARD.insetX,
        paddingVertical: ROW_CARD.gap / 2,
      }}
    >
      <RowCard>
        <TouchableOpacity style={styles.container} onPress={handlePress} activeOpacity={0.7}>
          <View style={styles.coverContainer}>
            {item.picUrl ? (
              <Image url={item.picUrl} style={styles.cover} />
            ) : (
              <View style={[styles.cover, styles.placeholder]}>
                <SvgIcon name="album-disc" size={24} color={theme['c-font-label']} />
              </View>
            )}
            <View style={styles.mvTag} pointerEvents="none">
              <Text size={9} color="#FFFFFF" numberOfLines={1}>
                MV
              </Text>
            </View>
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
        </TouchableOpacity>
      </RowCard>
    </View>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 6,
    paddingRight: 8,
  },
  coverContainer: {
    width: 104,
    height: 58,
    borderRadius: 6,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
  cover: { width: '100%', height: '100%' },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  mvTag: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  info: {
    flexGrow: 1,
    flexShrink: 1,
    marginLeft: 10,
  },
  duration: {
    flexGrow: 0,
    flexShrink: 0,
    marginLeft: 8,
  },
})
