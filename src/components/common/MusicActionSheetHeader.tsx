import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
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
  ({ musicInfo, info }: { musicInfo?: MusicActionSheetMusic | null; info?: ActionSheetInfo | null }) => {
    const { ak, s } = useAk()
    const title = info?.title ?? musicInfo?.name
    if (!title) return null
    const image = info?.image ?? musicInfo?.meta?.picUrl
    const subtitle =
      info?.subtitle ??
      [musicInfo?.singer || '未知歌手', musicInfo?.meta?.albumName].filter(Boolean).join(' · ')

    return (
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center' }}>
        <View
          style={{
            width: s(52),
            height: s(52),
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ak.borderSubtle,
          }}
        >
          <Image
            url={image}
            style={{ width: '100%', height: '100%', backgroundColor: ak.borderSubtle }}
          />
        </View>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, marginLeft: s(12) }}>
          <Text numberOfLines={1} size={16} style={{ fontWeight: '700', color: ak.fg }}>
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              size={12}
              color={ak.fgMuted}
              style={{ marginTop: s(2) }}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    )
  }
)
