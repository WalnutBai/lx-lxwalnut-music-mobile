import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'

import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { usePlayerMusicInfo, usePlayMusicInfo } from '@/store/player/hook'
import { handleLikeMusic } from '@/components/OnlineList/listAction'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'

const SongInfoCard = memo(() => {
  const { ak, s } = useAk()
  const t = useI18n()
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const [liked, setLiked] = useState(false)

  const raw = playMusicInfo.musicInfo
  const source = useMemo(() => (raw && 'source' in raw ? String(raw.source) : ''), [raw])
  const subtitle = [musicInfo.singer, musicInfo.album].filter(Boolean).join(' · ')

  const handleLike = useCallback(() => {
    if (source === 'local' || !source) {
      setLiked((v) => !v)
      return
    }
    const next = !liked
    setLiked(next)
    if (!next) return
    if (!raw) return
    void handleLikeMusic(raw as unknown as LX.Music.MusicInfoOnline).catch(() => {
      setLiked(false)
    })
  }, [liked, raw, source])


  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: s(10),
        padding: s(8),
        minHeight: s(62),
        marginBottom: s(9),
        borderWidth: 1,
        borderColor: ak.border,
        backgroundColor: ak.tile,
      }}
    >
      <Image
        url={musicInfo.pic ?? undefined}
        style={{
          width: s(64),
          height: s(64),
          backgroundColor: ak.surface2,
          borderWidth: 1,
          borderColor: ak.borderSubtle,
        }}
      />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 }}>
        <Text
          size={15}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '700' }}
        >
          {musicInfo.name || t('play_detail_nothing_playing')}
        </Text>
        {subtitle ? (
          <Text
            size={11}
            color={ak.fgMuted}
            numberOfLines={1}
            style={{ marginTop: s(3) }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Pressable
        onPress={handleLike}
        accessibilityRole="button"
        accessibilityState={{ selected: liked }}
        accessibilityLabel={liked ? t('uncollect') : t('collect')}
        style={{
          width: s(26),
          height: s(26),
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: liked ? ak.accent : ak.border,
          backgroundColor: liked ? ak.accent : 'transparent',
        }}
      >
        <Icon
          name={liked ? 'love-filled' : 'love'}
          rawSize={s(13)}
          color={liked ? ak.accentFg : ak.fgMuted}
        />
      </Pressable>
    </View>
  )
})

SongInfoCard.displayName = 'SongInfoCard'

export default SongInfoCard
