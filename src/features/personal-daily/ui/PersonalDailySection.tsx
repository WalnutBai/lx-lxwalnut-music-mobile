/**
 * ============================================================================
 * 首页「私人甄选」区块组件（自包含）
 * ============================================================================
 * 移植到另一个版本时，只需：
 *   1. 调整下方【移植改动点 A】的 4 条 import，指向目标项目里的等价模块
 *      （Text / Image / Icon / AppLogo / useTheme / useSurface / 尺寸工具）；
 *   2. 把本组件放进你的首页列表，并传入 3 个回调 props（见 interface Props）；
 *   3. 具体接入步骤见上层 README.md。
 *
 * 组件内部已经处理：每天生成 / App 回到前台跨天刷新 / 换一批 / 播放 / 详情跳转。
 * 核心推荐逻辑来自 ../core/personalDailyRec，本文件不含任何推荐算法。
 * ============================================================================
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AppState, TouchableOpacity, View, StyleSheet } from 'react-native'

/* 【移植改动点 A】改成目标项目里等价的 UI 基础组件 / hooks / 工具。 */
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import AppLogo from '@/components/common/AppLogo'
import { Icon } from '@/components/common/Icon'
import { useTheme, useSurface } from '@/store/theme/hook'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { PAGE, FONT } from '@/theme/sectionMetrics'

import {
  cachedPersonalDailyRec,
  getPersonalDailyRec,
  refreshPersonalDailyRec,
  RECOMMEND_CONFIG,
  type PersonalDailyRec,
  type MusicInfo,
} from '../core/personalDailyRec'
import '../core/deps' // 副作用 import：确保依赖适配层已装配

export interface PersonalDailySectionProps {
  /** 该歌单在播放列表体系中的唯一 id，例如 'personalDaily'。 */
  listId?: string
  /** 点击整卡 / 某首歌时，打开歌单详情。传入你页面里的「打开歌单详情」函数。 */
  onOpenDetail: (
    listId: string,
    meta: { title: string; subtitle: string; songs: MusicInfo[]; cover: string },
    scrollInfo?: MusicInfo | null
  ) => void
  /** 点击播放按钮时播放这些歌。传入你页面里的播放函数。 */
  onPlay: (songs: MusicInfo[], startIndex: number, section: string) => void | Promise<void>
  /** 可选：把该歌单注册进「长按定位当前播放」的定位器。不需要可省略。 */
  onRegisterLocator?: (listId: string, activate: (song: MusicInfo) => void) => () => void
  /** 可选：覆盖默认文案。 */
  titles?: { title?: string; coverTitle?: string; empty?: string; hint?: string }
}

const PX = {
  cover: scaleSizeW(78),
  cell: scaleSizeW(39),
  play: scaleSizeW(38),
}

const S = StyleSheet.create({
  section: { paddingHorizontal: scaleSizeW(PAGE.paddingH) },
  // 与首页 SectionHeader 保持同一标题行高度/间距规范
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: scaleSizeH(PAGE.sectionTitleGap) },
  headerSubtitle: { marginLeft: scaleSizeW(8), opacity: 0.6 },
  // 与首页 recBar 的刷新胶囊（S.recPill）保持一致
  refresh: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: 5,
    marginLeft: 8,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: scaleSizeW(10),
  },
  collage: {
    width: PX.cover,
    height: PX.cover,
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: 8,
    overflow: 'hidden',
  },
  cell: { width: PX.cell, height: PX.cell },
  body: { flex: 1, marginLeft: scaleSizeW(12) },
  play: {
    width: PX.play,
    height: PX.play,
    borderRadius: scaleSizeW(19),
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: scaleSizeW(8),
  },
  emptyCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: scaleSizeH(20),
    alignItems: 'center',
    justifyContent: 'center',
  },
})

const Cover = memo(
  ({ url, w, h, radius }: { url?: string; w: number; h: number; radius: number }) => {
    const theme = useTheme()
    const [failed, setFailed] = useState(false)
    useEffect(() => setFailed(false), [url])
    if (!url || failed)
      return (
        <View
          style={{
            width: w,
            height: h,
            borderRadius: radius,
            backgroundColor: theme['c-primary-background'],
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <AppLogo size={Math.min(w, h) * 0.62} />
        </View>
      )
    return (
      <Image url={url} onError={() => setFailed(true)} style={{ width: w, height: h, borderRadius: radius }} />
    )
  }
)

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

  const [songs, setSongs] = useState<MusicInfo[]>(() => (cachedPersonalDailyRec()?.songs ?? []))
  const [date, setDate] = useState(() => cachedPersonalDailyRec()?.date ?? '')
  const [busy, setBusy] = useState(false)
  const mountedRef = useRef(true)

  const apply = useCallback((rec: PersonalDailyRec | null) => {
    setSongs((rec?.songs ?? []) as MusicInfo[])
    setDate(rec?.date ?? '')
  }, [])

  const load = useCallback(() => {
    void getPersonalDailyRec()
      .then((rec) => {
        if (mountedRef.current) apply(rec)
      })
      .catch(() => {})
  }, [apply])

  // 每天生成一次；App 从后台回到前台且跨天时也重新生成。
  useEffect(() => {
    mountedRef.current = true
    load()
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') load()
    })
    return () => {
      mountedRef.current = false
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

  // 可选：注册长按定位，使「正在播放」能定位回本歌单。
  useEffect(() => {
    if (!onRegisterLocator || !songs.length) return
    return onRegisterLocator(listId, (song) => openDetail(song))
  }, [onRegisterLocator, listId, songs.length, openDetail])

  const handleRefresh = useCallback(() => {
    if (busy) return
    setBusy(true)
    void refreshPersonalDailyRec()
      .then((rec) => apply(rec))
      .catch(() => {})
      .finally(() => setBusy(false))
  }, [apply, busy])

  const title = titles?.title ?? RECOMMEND_CONFIG.title
  const coverTitle = titles?.coverTitle ?? RECOMMEND_CONFIG.coverTitle
  const emptyText = titles?.empty ?? RECOMMEND_CONFIG.subtitleEmpty
  const hintText = titles?.hint ?? RECOMMEND_CONFIG.subtitleHint

  return (
    <View style={S.section}>
      <View style={S.header}>
        <Text size={FONT.sectionTitle} color={theme['c-primary-font']} numberOfLines={1}>
          {title}
        </Text>
        <Text
          size={FONT.sectionAction}
          color={theme['c-primary-font']}
          numberOfLines={1}
          style={S.headerSubtitle}
        >
          {date ? `${date.slice(5).replace('-', '/')} · 每天更新` : '每天更新'}
        </Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={busy}
          onPress={handleRefresh}
          style={[S.refresh, { borderColor: surface.border }]}
        >
          <Text size={11} color={theme['c-font-label']}>{busy ? '生成中' : '刷新'}</Text>
        </TouchableOpacity>
      </View>

      {songs.length ? (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => openDetail()}
          style={[S.card, { backgroundColor: surface.surface, borderColor: surface.border }]}
        >
          <View style={[S.collage, { backgroundColor: theme['c-primary-background'] }]}>
            {songs.slice(0, 4).map((song, i) => (
              <View key={`${song.id}-${i}`} style={S.cell}>
                <Cover url={song.meta?.picUrl ?? undefined} w={PX.cell} h={PX.cell} radius={4} />
              </View>
            ))}
          </View>
          <View style={S.body}>
            <Text size={15} color={theme['c-primary-font']} numberOfLines={1}>{coverTitle}</Text>
            <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={{ marginTop: 4 }}>
              {`${songs.length} 首 · ${songs.slice(0, 2).map((s) => s.singer).filter(Boolean).join(' / ')}`}
            </Text>
            <Text size={10} color={theme['c-font-label']} numberOfLines={1} style={{ marginTop: 2 }}>
              {hintText}
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => void onPlay(songs, 0, section)}
            style={[S.play, { backgroundColor: theme['c-primary'] }]}
          >
            <Icon name="play" size={18} color="#fff" />
          </TouchableOpacity>
        </TouchableOpacity>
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
