import { memo } from 'react'
import { View } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import Image from './Image'
import Text from './Text'

export interface MusicActionSheetMusic {
  name: string
  singer?: string
  meta?: {
    picUrl?: string
    albumName?: string
  }
}

interface ActionSheetInfo {
  title: string
  subtitle?: string
  image?: string
}

export default memo(
  ({
    musicInfo,
    info,
  }: {
    musicInfo?: MusicActionSheetMusic | null
    info?: ActionSheetInfo | null
  }) => {
    const theme = useTheme()
    const title = info?.title ?? musicInfo?.name
    if (!title) return null
    const image = info?.image ?? musicInfo?.meta?.picUrl
    const subtitle =
      info?.subtitle ??
      [musicInfo?.singer || '未知歌手', musicInfo?.meta?.albumName].filter(Boolean).join(' · ')

    return (
      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
        <Image url={image} style={{ width: 56, height: 56, borderRadius: 8 }} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text numberOfLines={1} size={17} style={{ fontWeight: '600' }}>
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              size={13}
              color={theme['c-font-label']}
              style={{ marginTop: 5 }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    )
  }
)
