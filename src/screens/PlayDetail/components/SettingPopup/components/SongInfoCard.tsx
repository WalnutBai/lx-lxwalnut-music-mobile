import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { useSurface, useTheme } from '@/store/theme/hook'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { adjustColorOpacity } from '../cardColor'

const SongInfoCard = memo(() => {
  const theme = useTheme()
  // 卡片面统一走 surface（同侧栏 / 设置页），不再自己压一层 c-main-background
  const surface = useSurface()
  const musicInfo = usePlayerMusicInfo()
  const { width: windowWidth } = useWindowSize()
  const scale = getPageScaleSoft(windowWidth)
  const s = (value: number) => Math.round(value * scale)

  const subtitle = [musicInfo.singer, musicInfo.album].filter(Boolean).join(' · ')

  return (
    <View
      style={[
        styles.card,
        {
          borderRadius: s(12),
          padding: s(12),
          backgroundColor: surface.surface,
        },
      ]}
    >
      <Image
        url={musicInfo.pic ?? undefined}
        style={{ width: s(48), height: s(48), borderRadius: s(8) }}
      />
      <View style={{ flex: 1, marginLeft: s(12) }}>
        <Text numberOfLines={1} style={{ fontSize: s(15), fontWeight: '600' }}>
          {musicInfo.name || '未在播放'}
        </Text>
        {subtitle ? (
          <Text
            numberOfLines={1}
            size={12}
            color={theme['c-font-label']}
            style={{ marginTop: s(5), fontSize: s(12) }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </View>
  )
})

SongInfoCard.displayName = 'SongInfoCard'

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})

export default SongInfoCard
