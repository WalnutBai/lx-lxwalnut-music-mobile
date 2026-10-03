import { memo, useEffect, useRef, useState } from 'react'
import { Animated, Easing, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import { useMyList } from '@/store/list/hook'
import { useSettingValue } from '@/store/setting/hook'
import { usePlatformAccount, type PlatformAccountView, type PlatformCookieStatus } from '@/core/platformAccount'
import { getListMusics } from '@/core/list'
import { LIST_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import StatusBar from '@/components/common/StatusBar'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
import SonglistDetail from '@/screens/SonglistDetail'
import PlaylistManage from './PlaylistManage'
import { requestSettingSolo, type SettingSoloKey } from '@/core/settingSoloRequest'
import { usePlatformUserData, MY_PAGE_SOURCES, type MyPageSource, type OnlinePlaylistInfo } from './platformUserData'

/** 各平台 CK 状态文案（与在线列表切换卡片同一套措辞） */
const STATUS_TEXT: Record<PlatformCookieStatus, string> = {
  loggedOut: '未登录',
  unchecked: 'Cookie待检查',
  checking: '正在检查Cookie…',
  valid: 'Cookie有效',
  expired: 'Cookie已过期',
  error: 'Cookie检查失败',
}
/** 本地用户选项的固定小标题（本地无 CK 概念，按用户要求显示固定文字） */
const LOCAL_SUBTITLE = 'Ciallo'

/** 会话级缓存：收藏歌曲数跨挂载保留，重复进入「我的」页数据未变则零更新（固定缓存模式） */
let loveCountCache: number | null = null

/** 会话级缓存：试听列表歌曲数（同上） */
let auditionCountCache: number | null = null

/** 会话级缓存：当前选中的用户来源跨挂载保留。
 * 「我的」页随底部 Tab 切换会卸载重挂，source 存局部 state 会重置回本地用户（用户切了平台却被重置的根因） */
let sourceCache: MyPageSource = 'local'

/** 展开区高度：分隔线块 17（marginTop 12 + 1 + marginBottom 4）+ 4 个选项行 × 44。
 * 必须覆盖实际内容，小了会被 overflow:hidden 裁掉最后一行（酷狗行截断的根因） */
const SWITCHER_HEIGHT = 17 + 4 * 44

/**
 * 样式四专属「我的」页面（2026-10-03）。
 *
 * 仅在样式四底栏的「我的」入口进入（见 Content.tsx v4 分支的 tab 切换），其它样式不受影响。
 * 结构（按用户 2026-10-03 定义）：
 * 1. 顶部本地用户卡片：不显示登录状态，只显示收藏歌曲数 + 本地歌单数（不含收藏/试听两个内置列表）
 * 2. 「我的音乐」区块：左「我的收藏」卡片，右「试听列表」卡片（打开本地试听列表）
 *    顶部标题栏图标组（2026-10-04）：最近播放 → 下载 → 设置，「最近播放」进听歌统计
 *    （图标沿用侧边栏底部同一枚 music_time）
 */
export default memo(
  ({
    onOpenSettings,
    onOpenPlaylist,
  }: {
    onOpenSettings: () => void
    onOpenPlaylist: (listId: string) => void
  }) => {
  const theme = useTheme()
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  // allList = [试听(内置), 收藏(内置), ...用户自建歌单]，歌单数不含收藏和试听
  const allLists = useMyList()
  const playlistCount = Math.max(allLists.length - 2, 0)
  // 收藏歌曲数（love 列表歌曲总数），随收藏变动刷新；挂载即从缓存取值，首帧就有数
  const [loveCount, setLoveCount] = useState(() => loveCountCache ?? 0)
  // 试听列表歌曲数（「我的音乐」第二张卡 = 试听列表入口），挂载即从缓存取值
  const [auditionCount, setAuditionCount] = useState(() => auditionCountCache ?? 0)

  // 当前用户来源：本地 或 已登录的平台用户（点击用户卡片展开平台切换面板，2026-10-03）
  // 初始值取会话级缓存：切 Tab 回来保持上次选中的平台用户，不重置回本地
  const [source, setSourceState] = useState<MyPageSource>(() => sourceCache)
  const setSource = (id: MyPageSource) => {
    sourceCache = id
    setSourceState(id)
  }
  const [switcherExpanded, setSwitcherExpanded] = useState(false)
  const platformData = usePlatformUserData(source)
  // 三个平台的 CK 状态/资料（hook 纯响应式读缓存，不发请求）：卡片与展开选项的小标题共用
  const wyCookie = useSettingValue('common.wy_cookie')
  const txCookie = useSettingValue('common.tx_cookie')
  const kgCookie = useSettingValue('common.kg_cookie')
  const wyAccount = usePlatformAccount('wy', wyCookie)
  const txAccount = usePlatformAccount('tx', txCookie)
  const kgAccount = usePlatformAccount('kg', kgCookie)
  const accountMap: Record<Exclude<MyPageSource, 'local'>, PlatformAccountView> = {
    wy: wyAccount,
    tx: txAccount,
    kg: kgAccount,
  }
  const activeAccount = source === 'local' ? null : accountMap[source]

  // 卡片展示的收藏歌曲数 / 歌单数：本地用户与平台用户各取各的
  const statFav = source === 'local' ? loveCount : platformData.favCount
  const statLists =
    source === 'local'
      ? playlistCount
      : platformData.created.length + platformData.collected.length
  const cardTitle =
    source === 'local' ? t('my_page_user_name') : activeAccount?.profile?.name || '未登录'
  // 大卡片名称下的小标题：平台用户显示 CK 状态，本地显示固定文字（无 CK 概念）
  const cardSubtitle =
    source === 'local' ? LOCAL_SUBTITLE : STATUS_TEXT[accountMap[source].status]
  const platformIcon =
    MY_PAGE_SOURCES.find((item) => item.id === source)?.icon ?? 'artist'

  // 用户卡片自身即切换器：点击在卡片内部向下展开平台选项（动画参数与在线列表切换卡片一致：
  // 250ms inOut ease + 高度/透明度，useNativeDriver: false）
  const switchAnim = useRef(new Animated.Value(0)).current
  const toggleSwitcher = () => {
    const next = !switcherExpanded
    setSwitcherExpanded(next)
    Animated.timing(switchAnim, {
      toValue: next ? 1 : 0,
      duration: 250,
      easing: Easing.inOut(Easing.ease),
      useNativeDriver: false,
    }).start()
  }
  const selectSource = (id: MyPageSource) => {
    setSwitcherExpanded(false)
    switchAnim.stopAnimation()
    switchAnim.setValue(0)
    setSource(id)
  }

  useEffect(() => {
    let mounted = true
    const refresh = () => {
      void getListMusics(LIST_IDS.LOVE).then((musics) => {
        if (!mounted) return
        // 数据未变不触发任何更新
        const count = musics.length
        if (loveCountCache !== count) {
          loveCountCache = count
          setLoveCount(count)
        }
      })
      void getListMusics(LIST_IDS.DEFAULT).then((musics) => {
        if (!mounted) return
        const count = musics.length
        if (auditionCountCache !== count) {
          auditionCountCache = count
          setAuditionCount(count)
        }
      })
    }
    refresh()
    global.app_event.on('myListMusicUpdate', refresh)
    return () => {
      mounted = false
      global.app_event.off('myListMusicUpdate', refresh)
    }
  }, [])

  // 「我的收藏」卡片：平台用户时展示/打开该平台的「我喜欢/收藏」歌单（本地 = love 列表）
  const favRow = source === 'local' ? null : platformData.favorites
  const favCardSongs = source === 'local' ? loveCount : favRow?.songCount ?? 0
  const favCardLists =
    source === 'local'
      ? playlistCount
      : platformData.created.length + platformData.collected.length
  const openFavCard = () => {
    if (source === 'local') onOpenPlaylist(LIST_IDS.LOVE)
    else if (favRow) openOnlinePlaylist(favRow.info)
  }

  // 试听列表卡片入口：直接打开本地试听列表（内置列表，与平台用户无关）
  const openAuditionList = () => {
    onOpenPlaylist(LIST_IDS.DEFAULT)
  }

  const openPlayStats = () => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) navigations.pushPlayStatsScreen(componentId)
  }

  // 平台歌单详情：内联覆盖层（与在线歌单列表同一模式）。⚠️ 不能 push 独立屏：
  // SonglistDetail 的硬件返回处理会无条件调用 onBack（handleBack），
  // pushSonglistDetailScreen 不传 onBack → 按返回键即崩 handleBack is not a function
  const [onlineDetail, setOnlineDetail] = useState<OnlinePlaylistInfo | null>(null)
  const openOnlinePlaylist = (info: OnlinePlaylistInfo) => {
    setOnlineDetail(info)
  }
  const closeOnlineDetail = () => {
    setOnlineDetail(null)
  }

  const openDownloadManager = () => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) navigations.pushDownloadManagerScreen(componentId)
  }

  // 插件管理：不做独立屏，直接跳进设置容器，详情层只显示对应的一个 Section。
  // 请求经 settingSoloRequest 模块传递（设置页此刻可能尚未挂载，事件会丢），
  // 设置页挂载后消费（见 Setting/Vertical/Main.tsx），随后 onOpenSettings 切到设置页。
  const openPlugin = (key: SettingSoloKey) => {
    requestSettingSolo(key)
    onOpenSettings()
  }

  return (
    <>
      {/* 状态栏透明化由本页自持：正常布局是 Header 里渲染 StatusBar，「我的」页不套 Header，
          不补的话原生状态栏回到默认黑底（2026-10-03 顶部黑条 bug） */}
      <StatusBar />
      <ScrollView
        style={{ ...styles.container, paddingTop: statusBarHeight }}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
      {/* 大标题「我的」+ 右侧下载/设置按钮：与搜索/榜单页同一规格（状态栏下 10 起标题），
          三页 Tab 大标题在同一高度（2026-10-03 统一） */}
      <View style={styles.titleRow}>
        <Text size={22} color={theme['c-font']}>
          {t('bottom_nav_mine')}
        </Text>
        <View style={styles.topBar}>
          {/* 最近播放入口（图标沿用侧边栏底部同一枚 music_time，点击进听歌统计），位于下载左侧 */}
          <TouchableOpacity style={styles.gearBtn} activeOpacity={0.7} onPress={openPlayStats}>
            <Icon name="music_time" size={22} color={theme['c-font']} />
          </TouchableOpacity>
          {/* 下载管理入口（复用侧边栏底部的下载界面），位于设置左侧 */}
          <TouchableOpacity
            style={styles.gearBtn}
            activeOpacity={0.7}
            onPress={openDownloadManager}
          >
            <Icon name="download-2" size={22} color={theme['c-font']} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.gearBtn}
            activeOpacity={0.7}
            onPress={onOpenSettings}
          >
            <Icon name="setting" size={22} color={theme['c-font']} />
          </TouchableOpacity>
        </View>
      </View>

      {/* 用户卡片本体即切换器（2026-10-03 按用户要求直接改卡片，不外挂复用组件）：
          点击卡片在卡片内部向下展开平台选项，选中后卡片头像/名称/数量就地切换 */}
      <View
        style={[
          styles.userCard,
          { backgroundColor: theme['c-content-background'], borderColor: theme['c-border-background'] },
        ]}
      >
        <TouchableOpacity
          style={styles.userCardMain}
          activeOpacity={0.8}
          onPress={toggleSwitcher}
          accessibilityRole="button"
          accessibilityState={{ expanded: switcherExpanded }}
        >
          {source !== 'local' && activeAccount?.profile?.avatar ? (
            <Image url={activeAccount.profile.avatar} style={styles.platformAvatar} />
          ) : (
            <View style={[styles.avatar, { backgroundColor: theme['c-primary-light-700-alpha-500'] }]}>
              <SvgIcon
                name={source === 'local' ? 'artist' : platformIcon}
                size={26}
                color={theme['c-primary-font-active']}
              />
            </View>
          )}
          <View style={styles.userMeta}>
            <Text size={17} color={theme['c-font']}>
              {cardTitle}
            </Text>
            <Text size={11} color={theme['c-font-label']}>
              {cardSubtitle}
            </Text>
            <Text size={12} color={theme['c-font-label']}>
              {t('my_page_stat_love', { num: statFav })} /{' '}
              {t('my_page_stat_playlists', { num: statLists })}
            </Text>
          </View>
        </TouchableOpacity>
        <Animated.View
          pointerEvents={switcherExpanded ? 'auto' : 'none'}
          style={{
            height: switchAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, SWITCHER_HEIGHT],
            }),
            opacity: switchAnim,
            overflow: 'hidden',
          }}
        >
          <View style={[styles.switchDivider, { backgroundColor: theme['c-border-background'] }]} />
          {MY_PAGE_SOURCES.map((item) => {
            const selected = item.id === source
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.switchOption}
                activeOpacity={0.72}
                onPress={() => selectSource(item.id)}
              >
                {/* 固定尺寸图标槽位：各 SvgIcon 实际宽度不一（QQ 自带 1.3 倍、artist 描边留白多），
                    不加槽位会导致每行文字起点参差（图标与名称不对齐的根因） */}
                <View style={styles.switchOptionIcon}>
                  <SvgIcon
                    name={item.icon}
                    size={18}
                    color={selected ? theme['c-primary'] : theme['c-font-label']}
                  />
                </View>
                <View style={styles.switchOptionMeta}>
                  <Text
                    size={14}
                    style={selected ? styles.switchOptionBold : null}
                    color={selected ? theme['c-primary'] : theme['c-font']}
                    numberOfLines={1}
                  >
                    {item.id === 'local' ? t('my_page_user_name') : item.title}
                  </Text>
                </View>
              </TouchableOpacity>
            )
          })}
        </Animated.View>
      </View>

      <Text size={13} color={theme['c-font-label']} style={styles.sectionTitle}>
        {t('my_page_section_music')}
      </Text>

      <View style={styles.cardsRow}>
        {/* 我的收藏卡片：跳转到收藏歌单详情视图 */}
        <TouchableOpacity
          style={[
            styles.musicCard,
            {
              backgroundColor: theme['c-content-background'],
              borderColor: theme['c-border-background'],
            },
          ]}
          activeOpacity={0.7}
          onPress={openFavCard}
        >
          <Text size={15} color={theme['c-font']}>
            {t('list_name_love')}
          </Text>
          <Text size={12} color={theme['c-font-label']} style={styles.cardSub}>
            {t('my_page_count_songs', { num: favCardSongs })} ·{' '}
            {t('my_page_count_lists', { num: favCardLists })}
          </Text>
          <View style={[styles.cardFooter, { borderColor: theme['c-font-label'] }]}>
            <Icon name="chevron-right" size={12} color={theme['c-font']} />
          </View>
        </TouchableOpacity>

        {/* 试听列表卡片：打开本地试听列表（「最近播放」已移到顶部标题栏图标入口） */}
        <TouchableOpacity
          style={[
            styles.musicCard,
            {
              backgroundColor: theme['c-content-background'],
              borderColor: theme['c-border-background'],
            },
          ]}
          activeOpacity={0.7}
          onPress={openAuditionList}
        >
          <Text size={15} color={theme['c-font']}>
            {t('list_name_default')}
          </Text>
          <Text size={12} color={theme['c-font-label']} style={styles.cardSub}>
            {t('my_page_count_songs', { num: auditionCount })}
          </Text>
          <View style={[styles.cardFooter, { borderColor: theme['c-font-label'] }]}>
            <Icon name="chevron-right" size={12} color={theme['c-font']} />
          </View>
        </TouchableOpacity>
      </View>

      <Text size={13} color={theme['c-font-label']} style={styles.sectionTitle}>
        {t('my_page_section_plugin')}
      </Text>
      <View
        style={[
          styles.pluginCard,
          {
            backgroundColor: theme['c-content-background'],
            borderColor: theme['c-border-background'],
          },
        ]}
      >
        <TouchableOpacity
          style={styles.pluginRow}
          activeOpacity={0.7}
          onPress={() => openPlugin('sourceManage')}
        >
          <Icon name="album" size={20} color={theme['c-font']} />
          <Text size={14} color={theme['c-font']} style={styles.pluginLabel}>
            {t('setting_source_manage')}
          </Text>
          <Icon name="chevron-right" size={14} color={theme['c-font-label']} />
        </TouchableOpacity>
        <View style={[styles.pluginDivider, { backgroundColor: theme['c-border-background'] }]} />
        <TouchableOpacity
          style={styles.pluginRow}
          activeOpacity={0.7}
          onPress={() => openPlugin('sourceTest')}
        >
          <Icon name="play-outline" size={20} color={theme['c-font']} />
          <Text size={14} color={theme['c-font']} style={styles.pluginLabel}>
            {t('setting_basic_source_test_title')}
          </Text>
          <Icon name="chevron-right" size={14} color={theme['c-font-label']} />
        </TouchableOpacity>
      </View>

      {/* 歌单管理：对齐 LE Music 设计——无容器无区块标题，「自建歌单 N / 收藏歌单 N」
          文字 tab 与新建按钮直接平铺在页面上，列表行直接渲染 */}
      <PlaylistManage
        source={source}
        onOpenPlaylist={onOpenPlaylist}
        onOpenOnlinePlaylist={openOnlinePlaylist}
      />
    </ScrollView>
    {/* 平台歌单详情覆盖层（对齐 TxPlaylist/PlaylistList 的内联模式） */}
    {onlineDetail && (
      <View style={[StyleSheet.absoluteFill, styles.detailOverlay]}>
        <SonglistDetail
          info={onlineDetail}
          onBack={closeOnlineDetail}
          initialScrollToInfo={null}
        />
      </View>
    )}
    </>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    paddingHorizontal: 14,
  },
  content: {
    paddingBottom: 20,
  },
  // 标题行：大标题 + 右侧按钮组（与搜索/榜单页同一垂直定位：状态栏下 10）
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  // padding 7 → 按钮总高 36，与榜单刷新按钮/搜索识曲按钮同高（标题行行高三页一致）
  gearBtn: {
    padding: 7,
  },
  detailOverlay: {
    zIndex: 10,
    elevation: 10,
  },
  userCard: {
    marginTop: 6,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  // 卡片主行（头像 + 名称/数量），点击触发展开
  userCardMain: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // 展开区：卡片内顶部分隔线 + 平台选项行
  switchDivider: {
    height: 1,
    marginTop: 12,
    marginBottom: 4,
  },
  switchOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
  },
  switchOptionIcon: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchOptionMeta: {
    flex: 1,
    minWidth: 0,
    marginLeft: 12,
  },
  switchOptionBold: {
    fontWeight: '600',
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 平台用户头像（有 avatar 时直接铺图，与 avatar 同尺寸）
  platformAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
  },
  userMeta: {
    marginLeft: 14,
    gap: 4,
  },
  sectionTitle: {
    marginTop: 18,
    marginBottom: 10,
  },
  cardsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  musicCard: {
    flex: 1,
    padding: 14,
    borderRadius: 14,
    minHeight: 100,
    borderWidth: 1,
  },
  cardSub: {
    marginTop: 6,
  },
  cardFooter: {
    marginTop: 'auto',
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pluginCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
  },
  pluginRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
  },
  pluginLabel: {
    flex: 1,
    marginLeft: 12,
  },
  pluginDivider: {
    height: 1,
  },
})
