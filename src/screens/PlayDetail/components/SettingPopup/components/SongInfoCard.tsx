import { memo } from 'react'
import { View } from 'react-native'

import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { usePlayerMusicInfo } from '@/store/player/hook'
import { useI18n } from '@/lang'
import { useSheetPalette } from '@/components/common/menu/sheetKit'

const SongInfoCard = memo(() => {
  const { s, palette } = useSheetPalette()
  const t = useI18n()
  const musicInfo = usePlayerMusicInfo()

  const album = musicInfo.album

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(12),
        marginHorizontal: s(14),
        marginBottom: s(10),
        padding: s(10),
        borderRadius: s(16),
        backgroundColor: palette.card,
      }}
    >
      <Image
        url={musicInfo.pic ?? undefined}
        style={{
          width: s(62),
          height: s(62),
          borderRadius: s(10),
          backgroundColor: palette.chip,
        }}
      />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
        <Text size={16} color={palette.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
          {musicInfo.name || t('play_detail_nothing_playing')}
        </Text>
        {musicInfo.singer ? (
          <Text size={13} color={palette.fg2} numberOfLines={1} style={{ marginTop: s(2) }}>
            {musicInfo.singer}
          </Text>
        ) : null}
        {album ? (
          <Text size={12} color={palette.fg2} numberOfLines={1} style={{ marginTop: s(1) }}>
            {album}
          </Text>
        ) : null}
      </View>
    </View>
  )
})

SongInfoCard.displayName = 'SongInfoCard'

export default SongInfoCard
