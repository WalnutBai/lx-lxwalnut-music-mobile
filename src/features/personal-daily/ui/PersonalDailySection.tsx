import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AppState, TouchableOpacity, View, StyleSheet } from 'react-native'

import Text from '@/components/common/Text'
import { useTheme, useSurface } from '@/store/theme/hook'
import useCoverPalette from '@/utils/hooks/useCoverPalette'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { CARD, PAGE, FONT } from '@/theme/sectionMetrics'

import {
  cachedPersonalDailyRec,
  getPersonalDailyRec,
  refreshPersonalDailyRec,
  RECOMMEND_CONFIG,
  type PersonalDailyRec,
  type MusicInfo,
} from '../core/personalDailyRec'
import EditorialCollageCard from './styles/EditorialCollageCard'
import AuroraGlassCard from './styles/AuroraGlassCard'
import PosterDiscCard from './styles/PosterDiscCard'

export interface PersonalDailySectionProps {
  listId?: string
  onOpenDetail: (
    listId: string,
    meta: { title: string; subtitle: string; songs: MusicInfo[]; cover: string },
    scrollInfo?: MusicInfo | null
  ) => void
  onPlay: (songs: MusicInfo[], startIndex: number, section: string) => void | Promise<void>
  onRegisterLocator?: (listId: string, activate: (song: MusicInfo) => void) => () => void
  titles?: { title?: string; coverTitle?: string; empty?: string; hint?: string }
}

const DAILY_CARD_VARIANTS = [EditorialCollageCard, AuroraGlassCard, PosterDiscCard]
const DAILY_CARD_VARIANT = DAILY_CARD_VARIANTS[Math.floor(Math.random() * DAILY_CARD_VARIANTS.length)]

const S = StyleSheet.create({
  section: { paddingHorizontal: scaleSizeW(PAGE.paddingH) },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: scaleSizeH(8) },
  refresh: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: 4,
    marginLeft: 8,
  },
  emptyCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: scaleSizeH(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
})

const PersonalDailySection = ({
  listId = 'personal-daily',
  onOpenDetail,
  onPlay,
  onRegisterLocator,
  titles,
}: PersonalDailySectionProps) => {
  const theme = useTheme()
  const surface = useSurface()
  const section = 'personalDaily'

  const [songs, setSongs] = useState<MusicInfo[]>(() => cachedPersonalDailyRec()?.songs ?? [])
  const [date, setDate] = useState(() => cachedPersonalDailyRec()?.date ?? '')
  const [busy, setBusy] = useState(false)
  const [cardW, setCardW] = useState(() => scaleSizeW(369))
  const dominantColor = useCoverPalette(songs[0]?.meta?.picUrl)
  const requestRef = useRef<object | null>(null)
  const cardH = scaleSizeH(CARD.rowWide.height)

  const apply = useCallback((rec: PersonalDailyRec | null) => {
    setSongs((rec?.songs ?? []) as MusicInfo[])
    setDate(rec?.date ?? '')
  }, [])

  const load = useCallback(
    (force = false) => {
      if (force && requestRef.current) return
      const request = {}
      requestRef.current = request
      setBusy(true)
      void (force ? refreshPersonalDailyRec() : getPersonalDailyRec())
        .then((rec) => {
          if (requestRef.current === request && rec?.songs.length) apply(rec)
        })
        .catch(() => {})
        .finally(() => {
          if (requestRef.current !== request) return
          requestRef.current = null
          setBusy(false)
        })
    },
    [apply]
  )

  useEffect(() => {
    load()
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') load()
    })
    return () => {
      requestRef.current = null
      sub.remove()
    }
  }, [load])

  const openDetail = useCallback(
    (scrollInfo: MusicInfo | null = null) => {
      onOpenDetail(
        listId,
        {
          title: titles?.title ?? RECOMMEND_CONFIG.title,
          subtitle: `${songs.length} 首`,
          songs,
          cover: songs.find((s) => s.meta?.picUrl)?.meta?.picUrl ?? '',
        },
        scrollInfo
      )
    },
    [listId, onOpenDetail, songs, titles]
  )

  useEffect(() => {
    if (!onRegisterLocator || !songs.length) return
    return onRegisterLocator(listId, (song) => openDetail(song))
  }, [onRegisterLocator, listId, songs.length, openDetail])

  const handleRefresh = useCallback(() => load(true), [load])

  const title = titles?.title ?? RECOMMEND_CONFIG.title
  const coverTitle = titles?.coverTitle ?? RECOMMEND_CONFIG.coverTitle
  const emptyText = titles?.empty ?? RECOMMEND_CONFIG.subtitleEmpty
  const hintText = titles?.hint ?? RECOMMEND_CONFIG.subtitleHint
  const metaText = `${songs.length} 首 · ${songs
    .slice(0, 2)
    .map((s) => s.singer)
    .filter(Boolean)
    .join(' / ')}`
  const dateLabel = date ? date.slice(5).replace('-', '/') : ''
  const Card = DAILY_CARD_VARIANT

  return (
    <View style={S.section}>
      <View style={S.header}>
        <Text size={FONT.sectionTitle} color={theme['c-primary-font']} numberOfLines={1}>
          {title}
        </Text>
        <Text
          size={11}
          color={theme['c-font-label']}
          numberOfLines={1}
          style={{ marginLeft: scaleSizeW(8) }}
        >
          {date ? `${dateLabel} · 每天更新` : '每天更新'}
        </Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={busy}
          onPress={handleRefresh}
          style={[S.refresh, { borderColor: surface.border }]}
        >
          <Text size={11} color={theme['c-font-label']}>
            {busy ? '生成中' : '刷新'}
          </Text>
        </TouchableOpacity>
      </View>

      {songs.length ? (
        <View
          onLayout={(e) => {
            const nextW = e.nativeEvent.layout.width
            if (nextW > 0 && Math.abs(nextW - cardW) > 0.5) setCardW(nextW)
          }}
        >
          <Card
            width={cardW}
            height={cardH}
            songs={songs}
            coverTitle={coverTitle}
            hintText={hintText}
            metaText={metaText}
            dateLabel={dateLabel}
            dominantColor={dominantColor}
            primaryColor={theme['c-primary']}
            isDark={theme.isDark}
            onOpenDetail={() => openDetail()}
            onPlay={() => void onPlay(songs, 0, section)}
          />
        </View>
      ) : (
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={busy}
          onPress={handleRefresh}
          style={[S.emptyCard, { backgroundColor: surface.surface, borderColor: surface.border }]}
        >
          <Text size={FONT.cardSubtitle} color={theme['c-font-label']}>
            {busy ? '正在生成…' : emptyText}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

export default memo(PersonalDailySection)
