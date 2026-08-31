import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { getMvUrl as getWyMvUrl } from '@/utils/musicSdk/wy/mv.js'
import { getMvUrl as getTxMvUrl } from '@/utils/musicSdk/tx/mv.js'
import { getMvUrl as getKgMvUrl } from '@/utils/musicSdk/kg/mv.js'

type MvItem = LX.MvSearchResult['list'][number]

export default memo(({ item }: { item: MvItem }) => {
  const theme = useTheme()

  const handlePress = async () => {
    try {
      const id = String(
        item.source === 'kg'
          ? item.mixSongId || item.songId || item.id
          : item.vid || item.videoId || item.id
      )
      const data =
        item.source === 'wy'
          ? await getWyMvUrl(id)
          : item.source === 'tx'
            ? await getTxMvUrl(id)
            : await getKgMvUrl(id, item.name, item.singer)
      if (!data?.url) throw new Error('获取MV链接失败')
      global.app_event.showVideoPlayer(data.url)
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : '获取MV链接失败'
      toast(message)
    }
  }

  return (
    <TouchableOpacity style={styles.container} onPress={handlePress}>
      {item.picUrl ? (
        <Image url={item.picUrl} style={styles.cover} />
      ) : (
        <View style={[styles.cover, styles.placeholder]}>
          <Icon name="video" size={28} color={theme['c-font-label']} />
        </View>
      )}
      <View style={styles.info}>
        <Text size={16} numberOfLines={1}>
          {item.name}
        </Text>
        <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
          {item.singer || '未知歌手'}
        </Text>
        {item.duration ? (
          <Text size={12} color={theme['c-font-label']}>
            {item.duration}
          </Text>
        ) : null}
      </View>
      <Icon name="play" size={22} color={theme['c-font-label']} />
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: { height: 84, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
  cover: { width: 64, height: 64, borderRadius: 4 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(128,128,128,0.15)',
  },
  info: { flex: 1, marginHorizontal: 12, gap: 4 },
})
