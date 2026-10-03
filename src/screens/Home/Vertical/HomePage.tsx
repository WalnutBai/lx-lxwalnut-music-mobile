/**
 * 样式四专属首页（2026-10-03）
 * - 顶部「每日推荐」卡：日期 + 标题 + 已登录平台每日推荐歌曲总数 + 播放全部
 *   播放规则：合并所有可获取平台的每日推荐一起播放（酷狗匿名可拉；网易/QQ 需已登录）
 *   卡片封面 = 正在播放的歌曲封面（仅当该歌曲属于每日推荐集合才更新，其它歌曲不更换）
 * - 每日推荐歌单：已登录平台各一张（数列），点击播放该平台日推
 * - 推荐歌单：占位区块（内容待定）
 * - 平台歌单：企鹅(QQ 推荐歌单) / 网易(歌单广场) / 酷狗(歌单广场)，三接口均无需 CK（2026-10-03 匿名实测可用，见 .tmp/no-ck-apis.md）
 */
import { memo, useEffect, useRef, useState } from 'react'
import { BackHandler, Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import StatusBar from '@/components/common/StatusBar'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { usePlayerMusicInfo } from '@/store/player/hook'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { toast } from '@/utils/tools'
import { setTempList, setActiveList } from '@/core/list'
import { clearPlayedList } from '@/core/player/playedList'
import { playList } from '@/core/player/player'
import { LIST_IDS } from '@/config/constant'
import SonglistDetail from '@/screens/SonglistDetail'
import type { ListInfoItem } from '@/store/songlist/state'
import { consumeOnlinePlaylistBack } from '@/utils/onlinePlaylistBackState'
// 原有每日推荐列表视图（样式1/2/3 同款）
import DailyRec from '@/screens/Home/Views/DailyRec'
import TXDailyRec from '@/screens/Home/Views/DailyRec/TXDailyRec'
import KgDailyRec from '@/screens/Home/Views/KgDailyRec'
import txDailyRec from '@/utils/musicSdk/tx/dailyRec'
import wyDailyRec from '@/utils/musicSdk/wy/dailyRec'
import wySongList from '@/utils/musicSdk/wy/songList'
import kgDailyRec from '@/utils/musicSdk/kg/dailyRec'
import kgSongList from '@/utils/musicSdk/kg/songList'

type DailyResult = { source: 'wy' | 'tx' | 'kg'; list: any[] }
type PlatformGroup = { source: 'tx' | 'wy' | 'kg'; title: string; list: ListInfoItem[] }

const SOURCE_NAMES: Record<string, string> = { tx: '企鹅', wy: '网易', kg: '酷狗' }
const DAILY_TEMP_LIST_ID = 'home_daily_recommend'

/** 并发拉取各平台每日推荐：酷狗匿名可拉；网易/QQ 仅在已登录（有 CK）时参与 */
const fetchDailyAll = async (): Promise<DailyResult[]> => {
  const tasks: Array<Promise<DailyResult>> = []
  const failed: string[] = []

  tasks.push(
    kgDailyRec
      .getEverydayRecommend()
      .then((list: any[]): DailyResult => ({ source: 'kg', list: list ?? [] }))
      .catch(() => {
        failed.push(SOURCE_NAMES.kg)
        return { source: 'kg', list: [] }
      })
  )
  const wyCookie = settingState.setting['common.wy_cookie'] || ''
  if (wyCookie) {
    tasks.push(
      wyDailyRec
        .getList(wyCookie)
        .then((r: any): DailyResult => ({ source: 'wy', list: r?.list ?? [] }))
        .catch(() => {
          failed.push(SOURCE_NAMES.wy)
          return { source: 'wy', list: [] }
        })
    )
  }
  const txCookie = settingState.setting['common.tx_cookie'] || ''
  if (txCookie) {
    tasks.push(
      txDailyRec
        .getDailyRecommend()
        .then((r: any): DailyResult => ({ source: 'tx', list: r?.list ?? [] }))
        .catch(() => {
          failed.push(SOURCE_NAMES.tx)
          return { source: 'tx', list: [] }
        })
    )
  }

  const results = await Promise.all(tasks)
  void failed
  return results.filter((r) => r.list.length > 0)
}

/** 平台歌单：三个平台的免 CK 歌单来源 */
const fetchPlatformPlaylists = async (): Promise<PlatformGroup[]> => {
  const results = await Promise.all([
    txDailyRec
      .getRecommendSonglist(1, 20)
      .then((r: any) => ({
        source: 'tx' as const,
        title: SOURCE_NAMES.tx,
        list: (r?.songlists ?? []).slice(0, 20).map((p: any) => ({
          id: String(p.id),
          name: String(p.title ?? ''),
          author: '',
          img: String(p.picurl ?? ''),
          source: 'tx',
          total: Number(p.songnum ?? 0),
        })),
      }))
      .catch(() => null),
    wySongList
      .getList('hot', '', 1)
      .then((r: any) => ({
        source: 'wy' as const,
        title: SOURCE_NAMES.wy,
        list: (r?.list ?? []).slice(0, 20).map((p: any) => ({
          id: String(p.id),
          name: String(p.name ?? ''),
          author: '',
          img: String(p.img ?? ''),
          source: 'wy',
          total: Number(p.total ?? 0),
        })),
      }))
      .catch(() => null),
    kgSongList
      .getSongList('5', '', 1)
      .then((r: any) => ({
        source: 'kg' as const,
        title: SOURCE_NAMES.kg,
        list: (Array.isArray(r) ? r : []).slice(0, 20).map((p: any) => ({
          id: String(p.id),
          name: String(p.name ?? ''),
          author: '',
          img: String(p.img ?? ''),
          source: 'kg',
          total: Number(p.total ?? 0),
        })),
      }))
      .catch(() => null),
  ])
  return results.filter((g: any): g is PlatformGroup => g != null && g.list.length > 0)
}

const createStyle = ({ statusBarHeight }: { statusBarHeight: number }) =>
  StyleSheet.create({
    container: {
      flex: 1,
      paddingTop: statusBarHeight,
    },
    scrollContent: {
      paddingBottom: 24,
    },
    // ── 顶部每日推荐卡 ──
    hero: {
      borderRadius: 16,
      marginHorizontal: 16,
      marginTop: 10,
      padding: 16,
      overflow: 'hidden',
    },
    // 背景封面 + 半透明内容底色遮罩（保证主题色文字可读）
    heroBg: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
    heroMask: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
    },
    heroDate: {
      fontSize: 12,
    },
    heroTitle: {
      marginTop: 6,
    },
    heroSub: {
      marginTop: 4,
    },
    playBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      height: 36,
      borderRadius: 18,
      paddingHorizontal: 16,
      marginTop: 14,
    },
    playBtnIcon: {
      marginRight: 6,
    },
    // ── 区块通用 ──
    section: {
      marginTop: 20,
    },
    sectionTitle: {
      paddingHorizontal: 16,
    },
    sectionRow: {
      marginTop: 10,
      paddingLeft: 16,
    },
    // 横向滑动行的内容容器：右侧留出末尾卡片与屏幕边缘的间距
    rowContent: {
      paddingRight: 16,
    },
    // ── 每日推荐歌单（竖排列表行：封面左 + 名称/数量右） ──
    dailyList: {
      marginTop: 10,
      paddingHorizontal: 16,
    },
    dailyItem: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 10,
    },
    dailyCover: {
      width: 84,
      height: 84,
      borderRadius: 10,
    },
    dailyInfo: {
      flex: 1,
      marginLeft: 12,
    },
    dailyCount: {
      marginTop: 3,
    },
    // ── 推荐歌单占位 ──
    recCard: {
      width: 108,
      marginRight: 12,
    },
    recCover: {
      width: 108,
      height: 108,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    recName: {
      marginTop: 6,
    },
    // ── 平台歌单 ──
    platformTitle: {
      paddingHorizontal: 16,
      marginTop: 14,
    },
    plCard: {
      width: 120,
      marginRight: 12,
    },
    plCover: {
      width: 120,
      height: 120,
      borderRadius: 10,
    },
    plName: {
      marginTop: 6,
    },
    plCount: {
      marginTop: 2,
    },
    // 每日推荐展开层返回头
    detailHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: 6,
    },
    detailBackBtn: {
      paddingRight: 10,
    },
    // 歌单详情覆盖层（内联铺开在首页之上）
    detailOverlay: {
      zIndex: 2,
    },
  })

export default memo(() => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const styles = createStyle({ statusBarHeight })

  const [dailyTotal, setDailyTotal] = useState<number | null>(null)
  const [platformGroups, setPlatformGroups] = useState<PlatformGroup[]>([])
  const [selectedList, setSelectedList] = useState<ListInfoItem | null>(null)
  const dailyListsRef = useRef<DailyResult[]>([])
  const playingRef = useRef(false)
  const playingMusicInfo = usePlayerMusicInfo()
  // 每日推荐卡片封面：仅当正在播放的歌曲属于每日推荐集合时更新（其它歌曲不更换封面）
  const [heroCover, setHeroCover] = useState<string | null>(null)
  const [dailyGroups, setDailyGroups] = useState<DailyResult[]>([])
  // 当前展开的每日推荐歌单平台（展示原有列表样式视图）
  const [openDailySource, setOpenDailySource] = useState<'wy' | 'tx' | 'kg' | null>(null)
  const dailyIdSetRef = useRef<Set<string>>(new Set())

  // 把各平台日推结果登记进状态与 id 集合
  const ingestDaily = (results: DailyResult[]) => {
    dailyListsRef.current = results
    dailyIdSetRef.current = new Set(results.flatMap((r) => r.list.map((m: any) => String(m.id))))
    setDailyTotal(results.reduce((sum, r) => sum + r.list.length, 0))
    setDailyGroups(results)
  }

  const applyHeroCover = (info: any) => {
    if (!info?.id || !dailyIdSetRef.current.has(String(info.id))) return
    if (info.pic) setHeroCover(info.pic)
  }

  // 正在播放的歌曲变化：属于日推集合才更新卡片封面，否则保持不动
  useEffect(() => {
    applyHeroCover(playingMusicInfo)
  }, [playingMusicInfo])

  // 展开每日推荐列表视图时：硬件返回先让视图内部覆盖层（歌单详情）消费，再收起本视图
  useEffect(() => {
    if (!openDailySource) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (consumeOnlinePlaylistBack()) return true
      setOpenDailySource(null)
      return true
    })
    return () => sub.remove()
  }, [openDailySource])

  const now = new Date()
  const dateText = `${now.getMonth() + 1}月${now.getDate()}日 · 为你挑选`

  useEffect(() => {
    let mounted = true
    void fetchDailyAll().then((results) => {
      if (!mounted) return
      ingestDaily(results)
      // 若当前正在播放的已是日推歌曲（如刚点过播放全部），立即套用封面（直读播放器 state 防闭包过期）
      applyHeroCover(playerState.musicInfo)
    })
    void fetchPlatformPlaylists().then((groups) => {
      if (!mounted) return
      setPlatformGroups(groups)
    })
    return () => {
      mounted = false
    }
  }, [])

  /** 单个歌单写入临时列表并从第一首播放 */
  const playDailyList = async (list: any[]) => {
    await setTempList(DAILY_TEMP_LIST_ID, list as LX.Music.MusicInfoOnline[])
    clearPlayedList()
    setActiveList(LIST_IDS.TEMP)
    void playList(LIST_IDS.TEMP, 0)
  }

  const handlePlayAll = async () => {
    if (playingRef.current) return
    playingRef.current = true
    try {
      let results = dailyListsRef.current
      if (!results.length) {
        toast('正在获取每日推荐...')
        results = await fetchDailyAll()
        ingestDaily(results)
      }
      const merged = results.flatMap((r) => r.list)
      if (!merged.length) {
        toast('没有可播放的每日推荐')
        return
      }
      await playDailyList(merged)
      toast(`已播放 ${merged.length} 首每日推荐`)
    } catch (error) {
      toast(`播放失败: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      playingRef.current = false
    }
  }

  /** 展开平台每日推荐的原有列表样式视图 */
  const handleOpenGroup = (source: 'wy' | 'tx' | 'kg') => {
    setOpenDailySource(source)
  }

  const openPlaylist = (item: ListInfoItem) => {
    setSelectedList(item)
  }

  const placeholderNames = ['占位歌单一', '占位歌单二', '占位歌单三']

  return (
    <>
      <StatusBar />
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          {/* ── 顶部每日推荐卡（背景 = 正在播放的日推歌曲封面；非日推歌曲播放时不更换） ── */}
          <View style={[styles.hero, { backgroundColor: theme['c-primary-background'] }]}>
            {heroCover ? (
              <>
                <Image source={{ uri: heroCover }} style={styles.heroBg} blurRadius={10} />
                {/* 仅轻遮罩保文字可读，封面直接展示 */}
                <View
                  style={[styles.heroMask, { backgroundColor: theme['c-content-background'], opacity: 0.2 }]}
                />
              </>
            ) : null}
            <Text style={styles.heroDate} size={12} color={theme['c-font-label']}>
              {dateText}
            </Text>
            <Text style={styles.heroTitle} size={24} color={theme['c-font']}>
              每日推荐
            </Text>
            <Text style={styles.heroSub} size={13} color={theme['c-font-label']}>
              {dailyTotal == null ? '正在统计今日推荐...' : `${dailyTotal} 首，遇见熟悉与新鲜`}
            </Text>
            <TouchableOpacity
              style={[styles.playBtn, { backgroundColor: theme['c-primary'] }]}
              activeOpacity={0.75}
              onPress={handlePlayAll}
            >
              <Icon name="play" size={16} color={theme['c-primary-font']} style={styles.playBtnIcon} />
              <Text size={14} color={theme['c-primary-font']}>
                播放全部
              </Text>
            </TouchableOpacity>
          </View>

          {/* ── 每日推荐歌单：竖排列表行，每平台一张占满一行（点击展开原有列表样式；酷狗匿名恒显示，网易/QQ 未登录不显示）── */}
          {dailyGroups.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} size={16} color={theme['c-font']}>
                每日推荐歌单
              </Text>
              <View style={styles.dailyList}>
                {dailyGroups.map((group) => {
                  // 封面兜底链：日推首曲 meta.picUrl（每日30首/猜你喜欢路径）→ img（今日私享等走歌单详情转换的歌曲只有顶层 img、无 meta）
                  const first = group.list[0] as any
                  const thumb = first?.meta?.picUrl || first?.img || null
                  return (
                    <TouchableOpacity
                      key={group.source}
                      style={styles.dailyItem}
                      activeOpacity={0.75}
                      onPress={() => handleOpenGroup(group.source)}
                    >
                      {thumb ? (
                        <Image source={{ uri: thumb }} style={styles.dailyCover} />
                      ) : (
                        <View style={[styles.dailyCover, { backgroundColor: theme['c-primary-background'] }]} />
                      )}
                      <View style={styles.dailyInfo}>
                        <Text size={13} numberOfLines={1} color={theme['c-font']}>
                          {SOURCE_NAMES[group.source]} · 每日推荐
                        </Text>
                        <Text style={styles.dailyCount} size={11} color={theme['c-font-label']}>
                          {group.list.length} 首
                        </Text>
                      </View>
                    </TouchableOpacity>
                  )
                })}
              </View>
            </View>
          ) : null}

          {/* ── 推荐歌单（占位） ── */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle} size={16} color={theme['c-font']}>
              推荐歌单
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.sectionRow}
              contentContainerStyle={styles.rowContent}
            >
              {placeholderNames.map((name) => (
                <TouchableOpacity key={name} style={styles.recCard} activeOpacity={0.75}>
                  <View style={[styles.recCover, { backgroundColor: theme['c-primary-background'] }]}>
                    <Text size={12} color={theme['c-font-label']}>
                      占位
                    </Text>
                  </View>
                  <Text style={styles.recName} size={12} numberOfLines={1} color={theme['c-font']}>
                    {name}
                  </Text>
                  <Text size={10} color={theme['c-font-label']}>
                    -- 首
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>

          {/* ── 平台歌单（免 CK 实测可用） ── */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle} size={16} color={theme['c-font']}>
              平台歌单
            </Text>
            {platformGroups.map((group) => (
              <View key={group.source}>
                <Text style={styles.platformTitle} size={13} color={theme['c-font-label']}>
                  {group.title}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={styles.sectionRow}
                  contentContainerStyle={styles.rowContent}
                >
                  {group.list.map((item) => (
                    <TouchableOpacity
                      key={group.source + item.id}
                      style={styles.plCard}
                      activeOpacity={0.75}
                      onPress={() => openPlaylist(item)}
                    >
                      {item.img ? (
                        <Image source={{ uri: item.img }} style={styles.plCover} />
                      ) : (
                        <View style={[styles.plCover, { backgroundColor: theme['c-primary-background'] }]} />
                      )}
                      <Text style={styles.plName} size={12} numberOfLines={2} color={theme['c-font']}>
                        {item.name}
                      </Text>
                      <Text style={styles.plCount} size={10} color={theme['c-font-label']}>
                        {item.total} 首
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
      {/* 歌单详情覆盖层（点平台歌单 → 本页内铺开，返回收起；同搜索页方案） */}
      {selectedList ? (
        <View style={[StyleSheet.absoluteFill, styles.detailOverlay]}>
          <SonglistDetail
            info={selectedList}
            onBack={() => setSelectedList(null)}
            initialScrollToInfo={null}
          />
        </View>
      ) : null}
      {/* 每日推荐歌单展开层：复用样式1/2/3 的原有每日推荐列表视图 */}
      {openDailySource ? (
        <View style={[StyleSheet.absoluteFill, styles.detailOverlay, { backgroundColor: theme['c-main-background'] }]}>
          <View style={[styles.detailHeader, { paddingTop: statusBarHeight + 6 }]}>
            <TouchableOpacity
              style={styles.detailBackBtn}
              activeOpacity={0.7}
              onPress={() => setOpenDailySource(null)}
            >
              <Icon name="chevron-left" size={20} color={theme['c-font']} />
            </TouchableOpacity>
            <View>
              <Text size={16} color={theme['c-font']}>
                每日推荐
              </Text>
              <Text size={11} color={theme['c-font-label']}>
                {SOURCE_NAMES[openDailySource]}
              </Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            {openDailySource === 'wy' ? <DailyRec /> : null}
            {openDailySource === 'tx' ? <TXDailyRec section="daily" /> : null}
            {openDailySource === 'kg' ? <KgDailyRec /> : null}
          </View>
        </View>
      ) : null}
    </>
  )
})
