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
import {
  isPersonalDailyEnabled,
  setPersonalDailyEnabled,
  clearPersonalDailyData,
} from '../core/deps'

/** P0 隐私披露：画像只在本机生成，但关键词会发给平台上公开搜索接口。 */
const PRIVACY_DISCLOSURE =
  '本功能根据本机最近 30 天播放统计、播放历史和收藏生成关键词，并调用酷狗/网易云/QQ音乐公开搜索接口获取候选；数据不上传自建服务器，但搜索关键词会发给上述平台。'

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
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: scaleSizeH(8) },
  refresh: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scaleSizeW(10),
    paddingVertical: 4,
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
  privacyNote: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: scaleSizeW(12),
    paddingVertical: scaleSizeH(8),
  },
  privacyAction: {
    minHeight: 44,
    marginTop: scaleSizeH(8),
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: scaleSizeH(20),
    paddingHorizontal: scaleSizeW(12),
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
  const [switching, setSwitching] = useState(false)
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const enabledRef = useRef(false)
  const mountedRef = useRef(true)
  // 关闭时递增，避免已发起的生成/刷新结果回写 UI。
  const loadTokenRef = useRef(0)
  // 关闭前等待在途生成结束，确保清除画像不会被后续写入覆盖。
  const pendingRef = useRef<Array<Promise<unknown>>>([])

  const apply = useCallback((rec: PersonalDailyRec | null) => {
    setSongs((rec?.songs ?? []) as MusicInfo[])
    setDate(rec?.date ?? '')
  }, [])

  const trackPending = useCallback((task: Promise<unknown>) => {
    pendingRef.current.push(task)
    const forget = () => {
      pendingRef.current = pendingRef.current.filter((item) => item !== task)
    }
    void task.then(forget, forget)
  }, [])

  // 关闭状态下所有加载入口都必须直接返回，确保不再发起任何画像/搜索请求。
  const load = useCallback(() => {
    if (!enabledRef.current) return
    const token = loadTokenRef.current
    const task = getPersonalDailyRec().then((rec) => {
      if (mountedRef.current && enabledRef.current && token === loadTokenRef.current) apply(rec)
    })
    trackPending(task)
  }, [apply, trackPending])

  // 每天生成一次；App 从后台回到前台且跨天时也重新生成。开关状态由 deps 持久化。
  useEffect(() => {
    mountedRef.current = true
    void isPersonalDailyEnabled()
      .then((value) => {
        if (!mountedRef.current) return
        enabledRef.current = value
        setEnabled(value)
        if (value) load()
        else apply(null)
      })
      .catch(() => {
        if (!mountedRef.current) return
        enabledRef.current = true
        setEnabled(true)
        load()
      })
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') load()
    })
    return () => {
      mountedRef.current = false
      sub.remove()
    }
  }, [apply, load])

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

  // 可选：注册长按定位，使「正在播放」能定位回本歌单。关闭后注销。
  useEffect(() => {
    if (!enabled || !onRegisterLocator || !songs.length) return
    return onRegisterLocator(listId, (song) => openDetail(song))
  }, [enabled, onRegisterLocator, listId, songs.length, openDetail])

  const handleRefresh = useCallback(() => {
    if (busy || !enabledRef.current) return
    const token = loadTokenRef.current
    setBusy(true)
    const task = refreshPersonalDailyRec().then((rec) => {
      if (mountedRef.current && enabledRef.current && token === loadTokenRef.current) apply(rec)
    })
    trackPending(task)
    void task.catch(() => {}).finally(() => setBusy(false))
  }, [apply, busy, trackPending])

  const handleDisable = useCallback(() => {
    if (switching) return
    setSwitching(true)
    // 内存开关立刻关闭：在途任务不再回写 UI，也不会新增加载。
    loadTokenRef.current += 1
    enabledRef.current = false
    setEnabled(false)
    apply(null)
    void (async () => {
      // 等在途生成落盘后再清除，避免清除结果被随后的写入覆盖。
      await Promise.all(pendingRef.current.slice().map((task) => task.catch(() => {})))
      try {
        await setPersonalDailyEnabled(false)
      } catch {}
      try {
        await clearPersonalDailyData()
      } catch {}
    })().finally(() => {
      if (mountedRef.current) setSwitching(false)
    })
  }, [apply, switching])

  const handleEnable = useCallback(() => {
    if (switching) return
    setSwitching(true)
    void setPersonalDailyEnabled(true)
      .then(() => {
        if (!mountedRef.current) return
        enabledRef.current = true
        setEnabled(true)
        load()
      })
      .catch(() => {})
      .finally(() => {
        if (mountedRef.current) setSwitching(false)
      })
  }, [load, switching])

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
        <Text size={11} color={theme['c-font-label']} numberOfLines={1} style={{ marginLeft: scaleSizeW(8) }}>
          {date ? `${date.slice(5).replace('-', '/')} · 每天更新` : '每天更新'}
        </Text>
        <View style={{ flex: 1 }} />
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={busy || !enabled}
          onPress={handleRefresh}
          style={[S.refresh, { borderColor: surface.border }]}
        >
          <Text size={11} color={theme['c-font-label']}>{busy ? '生成中' : '刷新'}</Text>
        </TouchableOpacity>
      </View>

      <View
        style={[
          S.privacyNote,
          { backgroundColor: surface.surface, borderColor: surface.border },
        ]}
      >
        <Text size={FONT.cardSubtitle} color={theme['c-font-label']}>
          {PRIVACY_DISCLOSURE}
        </Text>
      </View>

      {enabled === false ? (
        <View
          style={[
            S.disabledCard,
            { backgroundColor: surface.surface, borderColor: surface.border },
          ]}
        >
          <Text size={FONT.cardSubtitle} color={theme['c-font-label']}>
            个性化推荐已关闭，不会生成推荐或发起搜索。
          </Text>
        </View>
      ) : songs.length ? (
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
          disabled={busy || !enabled}
          onPress={handleRefresh}
          style={[S.emptyCard, { backgroundColor: surface.surface, borderColor: surface.border }]}
        >
          <Text size={FONT.cardSubtitle} color={theme['c-font-label']}>
            {busy ? '正在生成…' : emptyText}
          </Text>
        </TouchableOpacity>
      )}

      {enabled === null ? null : (
        <TouchableOpacity
          activeOpacity={0.7}
          disabled={switching}
          onPress={enabled ? handleDisable : handleEnable}
          style={[
            S.privacyAction,
            { backgroundColor: surface.surface, borderColor: surface.border },
          ]}
        >
          <Text size={FONT.cardSubtitle} color={theme['c-font-label']}>
            {switching ? '处理中…' : enabled ? '关闭个性化推荐 / 清除画像' : '重新开启'}
          </Text>
        </TouchableOpacity>
      )}
    </View>
  )
}

export default memo(PersonalDailySection)
