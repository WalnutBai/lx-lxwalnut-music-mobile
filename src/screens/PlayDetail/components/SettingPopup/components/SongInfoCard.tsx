import { memo, useCallback, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import Image from '@/components/common/Image'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { usePlayerMusicInfo, usePlayMusicInfo } from '@/store/player/hook'
import { handleLikeMusic } from '@/components/OnlineList/listAction'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useDesign } from '../design'
import { useI18n } from '@/lang'

const qualityLabel = (meta: unknown): string => {
  if (!meta || typeof meta !== 'object') return ''
  if ('ext' in meta && typeof meta.ext === 'string' && meta.ext) return meta.ext.toUpperCase()
  if ('_qualitys' in meta && meta._qualitys) {
    const q = meta._qualitys as Record<string, unknown>
    if (q.flac24bit) return 'FLAC 24BIT'
    if (q.flac) return 'FLAC'
    if (q['320k']) return '320K'
    if (q['192k']) return '192K'
    return '128K'
  }
  return ''
}

const Chip = ({ label }: { label: string }) => {
  const d = useDesign()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)
  return (
    <View
      style={{
        borderWidth: 1,
        borderColor: d.line,
        paddingHorizontal: s(5),
        paddingVertical: s(3),
        marginRight: s(4),
        backgroundColor: d.band,
      }}
    >
      <Text size={8} style={{ color: d.dim, letterSpacing: 0.9, textTransform: 'uppercase' }}>
        {label}
      </Text>
    </View>
  )
}

const SongInfoCard = memo(() => {
  const d = useDesign()
  const t = useI18n()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const [liked, setLiked] = useState(false)

  const raw = playMusicInfo.musicInfo
  const quality = useMemo(() => (raw && 'meta' in raw ? qualityLabel(raw.meta) : ''), [raw])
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
        minHeight: s(62),
        padding: s(8),
        borderWidth: 1,
        borderLeftWidth: 3,
        borderColor: d.border,
        borderLeftColor: d.accent,
        backgroundColor: d.card,
      }}
    >
      <Image url={musicInfo.pic ?? undefined} style={{ width: s(64), height: s(64) }} />
      <View style={{ flex: 1, flexShrink: 1, marginLeft: s(10), paddingVertical: s(6) }}>
        <Text
          size={14}
          numberOfLines={1}
          style={{ color: d.text, fontWeight: '800', letterSpacing: 0.3 }}
        >
          {musicInfo.name || t('play_detail_nothing_playing')}
        </Text>
        {subtitle ? (
          <Text size={10.5} numberOfLines={1} style={{ marginTop: s(3), color: d.dim }}>
            {subtitle}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', marginTop: s(5), alignItems: 'center' }}>
          <Chip label="track" />
          {quality ? <Chip label={quality} /> : null}
          {source ? <Chip label={source} /> : null}
        </View>
      </View>
      <Pressable
        onPress={handleLike}
        accessibilityRole="button"
        accessibilityState={{ selected: liked }}
        accessibilityLabel={liked ? t('uncollect') : t('collect')}
        style={{
          width: s(32),
          height: s(32),
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: liked ? d.accent : d.line,
          backgroundColor: liked ? d.accentSoft : 'transparent',
        }}
      >
        <Icon
          name={liked ? 'love-filled' : 'love'}
          rawSize={s(16)}
          color={liked ? d.accent : d.dim}
        />
      </Pressable>
    </View>
  )
})

SongInfoCard.displayName = 'SongInfoCard'

export default SongInfoCard
