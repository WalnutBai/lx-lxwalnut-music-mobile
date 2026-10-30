// [LX-SONGLIST-FIX-20260912] 歌单网格分页修复版本
//
// 本文件修的是「歌单网格（多列、列数随字体变化）滑到底不加载 / 卡片闪烁」这一类问题，要点：
// 1. 分页只按父级 status 判断，**绝不自己预置 'loading' 闸门**（预置闸门一旦没人来清就会被永久卡死）。
// 2. 触底有 3 条独立触发：onEndReached / onScroll 几何判据 / 滑动停止判据，
//    都不依赖虚拟列表上报的内容高（它含未渲染行的估算占位，会大于真实可滚范围）。
// 3. 触底失败可自愈（冷却 + 限次），一次瞬时失败不会让分页永久哑掉。
// 4. 记忆逻辑只决定「要不要写回位置」，绝不允许拦下分页；且有确定收敛出口。
import {
  useRef,
  useState,
  useMemo,
  forwardRef,
  useImperativeHandle,
  useEffect,
  useCallback,
} from 'react'
import {
  FlatList,
  View,
  RefreshControl,
  type FlatListProps,
  Keyboard,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

import ListItem from './ListItem'
import { type ListInfoItem } from '@/store/songlist/state'
import { useLayout, useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { scaleSizeW, getPageScale } from '@/utils/pixelRatio'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { SONG_LIST_SCROLL_POSITION_KEY } from '@/config/constant'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { getListPosition, saveListPosition } from '@/utils/data'

type FlatListType = FlatListProps<ListInfoItem>

const MIN_WIDTH = scaleSizeW(110)
const GAP = scaleSizeW(20)
/** 恢复位置时判定「已到位」的容差 */
const RESTORE_TOLERANCE = 80
/** 恢复位置的迭代次数上限 */
const RESTORE_MAX_ATTEMPTS = 30
/** 恢复会话兜底时长：到点未收敛就放弃恢复，保证记忆逻辑一定回到可用状态 */
const RESTORE_TIMEOUT = 3000
/** 触底判定口径，用于 FlatList 自己的 onEndReachedThreshold（视口高度的比例） */
const END_REACHED_RATIO = 0.6
/**
 * 滚动里判定「该加载下一页」用的距底阈值（视口高度的比例）。
 * 不能沿用 0.6：2 列下虚拟列表上报的内容高比真实可滚范围大，
 * 0.6 屏的触发线够不到 → 表现为「滑到底怎么都不触发」。放宽到 3 屏保证可达。
 * 注意必须在 onScroll 里判：滑到物理极限后继续拖，列表不动，
 * Android 不派发 onScrollEndDrag / onMomentumScrollEnd，靠 settle 回调收不到。
 *
 * 几何上它是自洽的：触发带起点 = 内容高 − (1+k)·视口，而理论最大偏移 = 内容高 − 视口，
 * 两者恒差 k·视口。只要 k > 0，触发带就必然被穿过 —— 与字体倍率、DPI、分辨率无关。
 */
const END_SCROLL_TRIGGER_RATIO = 3
/** 正常触底请求的节流间隔 */
const LOAD_MORE_COOLDOWN = 500
/** 失败后重试的冷却间隔（失败态下放宽，避免打平台接口） */
const ERROR_RETRY_COOLDOWN = 3000
/** 失败态下最多自动重试几次（列表真的长长后自动归零） */
const ERROR_RETRY_MAX = 3
/** 加载完成后自动续拉的最大次数（防某页返回空数据时死循环） */
const AUTO_REFIRE_MAX = 2

export interface ListProps {
  onRefresh: () => void
  onLoadMore: () => void
  onOpenDetail: (item: ListInfoItem, index: number) => void
  /** 滚动位置记忆的存储 key；缺省用歌单界面的公共 key（其它使用方必须传独立 key） */
  scrollPositionKey?: string
  /**
   * 可选透传的滚动回调（双 Dock 折叠用，2026-10-30）。
   * ⚠️ 本组件**自己**已经有一个 `onScroll`（触底几何判据，不能丢），所以这里是**组合**：
   * 先跑内部 `handleScroll`，再调这个。覆盖会让「滑到底不自动续页」变成功能回退。
   */
  onScroll?: FlatListType['onScroll']
}
export type Status = 'loading' | 'refreshing' | 'end' | 'error' | 'idle'

export interface ListType {
  setList: (list: ListInfoItem[], showSource?: boolean) => void
  setStatus: (val: Status) => void
  scrollToTop: () => void
}

export default forwardRef<ListType, ListProps>(
  (
    { onRefresh, onLoadMore, onOpenDetail, scrollPositionKey = SONG_LIST_SCROLL_POSITION_KEY, onScroll },
    ref
  ) => {
    const bottomSafePadding = useBottomPlayerSafePadding()
    const flatListRef = useRef<FlatList>(null)
    const [currentList, setList] = useState<ListInfoItem[]>([])
    const [showSource, setShowSource] = useState(false)
    const [status, setStatus] = useState<Status>('idle')
    const { onLayout, width } = useLayout()
    const { width: windowW } = useWindowSize()
    // 整页等比系数（基准 = 用户手机横屏实测 869dp，见 getPageScale）：
    // 手机（≤869dp）k=1 逐像素不变；车机/投屏整页同乘 k，比例与手机一致。
    // 卡片封面宽随容器宽自适应本就 ≈k 倍，这里只需把卡片内部的写死字号/边距/圆角拉齐到 k。
    const pageScale = getPageScale(windowW)
    const rowInfo = useMemo(() => {
      // 极端字体（如 2.0 倍）+ 极窄容器（分屏 / 横屏小窗）下 width-GAP 可能 ≤ 0，
      // 不夹紧会算出 0 或负数列宽 → 卡片直接不可见。统一夹到 ≥ 1。
      const w = Math.max(width - GAP, 1)
      // n 是「大概能放几列」的估算。width 为 0 时 n 会是 0 / NaN，除零得到 Infinity，
      // num 会退化成 2 而列宽变成负数，因此这里必须先把 n 夹住。
      let n = width / (MIN_WIDTH + GAP)
      if (!(n > 0)) n = 1
      if (n > 10) n = 10
      const computedItemWidth = Math.max(Math.floor(w / n), 1)
      const num = Math.max(Math.floor(width / computedItemWidth), 2)
      return {
        num,
        // 取整：小数宽度会让图片高度、行高、内容总高全是小数，内容高在 ±1px 间反复抖动，
        // 布局被反复重新测量 → 拖慢填充、也拖慢滚动。取整后行高稳定。
        width: Math.max(Math.floor(w / num), 1),
      }
    }, [width])
    const theme = useTheme()

    // 父级分页状态镜像。滚动回调是 useCallback 闭包，读 status state 会拿到过期值。
    const statusRef = useRef<Status>('idle')
    useEffect(() => {
      statusRef.current = status
    }, [status])

    // —— 滚动位置记忆状态机 ——
    // pendingRestore 非空 = 正在回填记忆位置；此期间不写回位置（中间态会覆盖已存位置）。
    // 铁律：记忆逻辑只允许决定「要不要写回位置」，绝不允许拦下分页加载。
    // pendingRestore 有确定收敛出口（滚到目标 / 迭代超限 / 用户拖动接管 / 兜底超时），不会卡死。
    const pendingRestoreRef = useRef<number | null>(null)
    const restoreAttemptsRef = useRef(0)
    const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
    // 每轮只认「比上次更长」的内容：内容没长高时再滚也是被钳制，白滚
    const lastRestoreHeightRef = useRef(0)
    // 记忆只在挂载后读一次，否则每次翻页 currentList 变化都会重读位置并跳回去
    const memoryReadRef = useRef(false)
    // 用户实际到达过的最深滚动偏移 + 最近一次偏移（用于「已经滑不动了」判定）
    const maxOffsetRef = useRef(0)
    const lastOffsetRef = useRef(0)
    // 最近一次滚动几何。事件回调里读它拿最新值（state 在闭包里会过期）。
    const metricsRef = useRef({ offset: 0, contentH: 0, viewportH: 0 })

    // 列数由「字体大小 × 屏幕宽度」共同决定。列数一变，FlatList 会因为 key 变化整体重挂载、
    // 滚动位置归零，此时旧的「最深偏移」已经不代表新列表了，必须清空。
    // 否则触发判定会拿旧列表的深度去和新列表比较：字体调小（3 列，内容变短）时旧的最深偏移
    // 可能永远够不到 → 「滑到底也不触发」；字体调大（2 列）时旧值偏小 → 会误触发。
    useEffect(() => {
      maxOffsetRef.current = 0
      lastOffsetRef.current = 0
      metricsRef.current.offset = 0
      metricsRef.current.contentH = 0
    }, [rowInfo.num])

    const finishRestore = useCallback(() => {
      pendingRestoreRef.current = null
      restoreAttemptsRef.current = 0
      lastRestoreHeightRef.current = 0
      if (restoreTimerRef.current != null) {
        clearTimeout(restoreTimerRef.current)
        restoreTimerRef.current = null
      }
    }, [])

    // 迭代逼近：FlatList 虚拟渲染下内容是「滚到哪渲染到哪」逐步长高的，
    // 一次性 scrollToOffset 会被钳制到当前可及范围，必须滚一段 → 内容长一段 → 再滚。
    const runRestoreStep = useCallback(
      (contentHeight?: number, actualOffset?: number) => {
        const target = pendingRestoreRef.current
        if (target == null) return

        if (actualOffset != null && Math.abs(actualOffset - target) <= RESTORE_TOLERANCE) {
          finishRestore()
          void saveListPosition(scrollPositionKey, target)
          return
        }

        if (contentHeight != null) {
          // 内容还没长到目标位置，或本轮没比上轮更长（被钳制），都只能等，白滚无意义
          if (contentHeight < target) return
          if (contentHeight <= lastRestoreHeightRef.current) return
          lastRestoreHeightRef.current = contentHeight
        }

        if (++restoreAttemptsRef.current > RESTORE_MAX_ATTEMPTS) {
          finishRestore()
          return
        }
        flatListRef.current?.scrollToOffset({ offset: target, animated: false })
      },
      [finishRestore, scrollPositionKey]
    )

    // 数据就绪（列表非空且已布局）后读取一次记忆位置并开始回填
    useEffect(() => {
      if (memoryReadRef.current || currentList.length === 0 || width == 0) return
      memoryReadRef.current = true
      let cancelled = false
      const key = scrollPositionKey
      void getListPosition(key).then((offset) => {
        if (cancelled) return
        if (!offset) return
        pendingRestoreRef.current = offset
        restoreAttemptsRef.current = 0
        lastRestoreHeightRef.current = 0
        runRestoreStep()
        restoreTimerRef.current = setTimeout(() => {
          if (pendingRestoreRef.current == null) return
          finishRestore()
        }, RESTORE_TIMEOUT)
      })
      return () => {
        cancelled = true
      }
    }, [currentList.length, width, scrollPositionKey, runRestoreStep, finishRestore])

    useEffect(
      () => () => {
        if (restoreTimerRef.current != null) clearTimeout(restoreTimerRef.current)
      },
      []
    )

    useImperativeHandle(
      ref,
      () => ({
        setList(list, showSource = false) {
          setList(list)
          setShowSource(showSource)
        },
        setStatus(val) {
          statusRef.current = val
          setStatus(val)
        },
        scrollToTop() {
          // 回到顶部即作废本次记忆，并记下 0，避免下次进入又被拉回旧位置。
          // 同时清掉「最深偏移」，否则旧深度会让「已滑到最深」判定失真。
          finishRestore()
          memoryReadRef.current = true
          maxOffsetRef.current = 0
          lastOffsetRef.current = 0
          metricsRef.current.offset = 0
          void saveListPosition(scrollPositionKey, 0)
          flatListRef.current?.scrollToOffset({ offset: 0, animated: false })
        },
      }),
      [finishRestore, scrollPositionKey]
    )

    // 触底请求加载。
    // ⚠️ 只按父级 status 判断，不自己预置 'loading' 闸门：预置闸门一旦没人来清就会被永久卡死。
    // ⚠️ 必须能自愈：父级请求失败只会把 status 设成 'error'，若这里一见非 idle 就永久拒绝，
    // 一次瞬时失败（限流/超时）就会让后续所有触底请求全部哑掉。
    const lastLoadMoreAtRef = useRef(0)
    const errorRetryCountRef = useRef(0)
    useEffect(() => {
      // 列表真的长长了 = 上一轮加载成功，重置失败重试预算
      errorRetryCountRef.current = 0
    }, [currentList.length])

    const handleLoadMore = useCallback(() => {
      const current = statusRef.current
      // end = 后端已无更多数据；loading/refreshing = 请求进行中 → 都不再请求
      if (current == 'end' || current == 'loading' || current == 'refreshing') return
      const isError = current == 'error'
      if (isError && errorRetryCountRef.current >= ERROR_RETRY_MAX) return
      const now = Date.now()
      if (now - lastLoadMoreAtRef.current < (isError ? ERROR_RETRY_COOLDOWN : LOAD_MORE_COOLDOWN)) {
        return
      }
      lastLoadMoreAtRef.current = now
      if (isError) errorRetryCountRef.current += 1
      onLoadMore()
    }, [onLoadMore])

    // RN 自己的触底信号。它每个 contentLength 只允许触发一次（内部锁存），
    // 所以只把它当作三条触发之一，不当唯一入口。
    const handleEndReached = useCallback(() => {
      handleLoadMore()
    }, [handleLoadMore])

    // 滚动：更新几何 → 位置写回/记忆回填 → 触底兜底
    const handleScroll = useCallback(
      ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        const { contentOffset, contentSize, layoutMeasurement } = nativeEvent

        lastOffsetRef.current = contentOffset.y
        // 记录用户到达过的最深偏移：这是「用户实际能滑到哪」的唯一可信来源。
        // 不能用 contentSize - viewport 反推 —— 虚拟列表上报的内容高是「实测 + 估算占位」
        // 拼出来的，会大于真实可滚范围，于是手指已经到底、判定式还没归零。
        if (contentOffset.y > maxOffsetRef.current) maxOffsetRef.current = contentOffset.y

        metricsRef.current.offset = contentOffset.y
        metricsRef.current.contentH = contentSize.height
        metricsRef.current.viewportH = layoutMeasurement.height

        if (pendingRestoreRef.current != null) {
          runRestoreStep(contentSize.height, contentOffset.y)
        } else {
          void saveListPosition(scrollPositionKey, contentOffset.y)
        }

        if (contentSize.height === 0 || layoutMeasurement.height === 0) return
        const distanceToEnd = contentSize.height - contentOffset.y - layoutMeasurement.height
        if (distanceToEnd <= layoutMeasurement.height * END_SCROLL_TRIGGER_RATIO) {
          handleLoadMore()
        }
      },
      [handleLoadMore, runRestoreStep, scrollPositionKey]
    )

    // 用户这次滑动「停下来了」时的兜底，双判据取或：
    // ① 停在离历史最深位置一屏以内（说明他已经滑不动了）；
    // ② 距底不足 END_SCROLL_TRIGGER_RATIO 屏（与 onScroll 同口径）。
    // 为什么不能只用①：2 列下「距底」触发线可能永远够不到，
    // 而「正好停在最深」在快速滑动、字体放大导致行高变化时也未必成立，所以要互相兜底。
    const handleScrollSettled = useCallback(() => {
      const { contentH, viewportH } = metricsRef.current
      const gapToDeepest = maxOffsetRef.current - lastOffsetRef.current
      const nearDeepest = maxOffsetRef.current > 0 && gapToDeepest <= Math.max(2, viewportH)
      const nearEnd =
        contentH > 0 &&
        viewportH > 0 &&
        contentH - lastOffsetRef.current - viewportH <= viewportH * END_SCROLL_TRIGGER_RATIO
      if (!nearDeepest && !nearEnd) return
      handleLoadMore()
    }, [handleLoadMore])

    const handleScrollBeginDrag = useCallback(() => {
      Keyboard.dismiss()
      finishRestore()
    }, [finishRestore])

    const handleContentSizeChange = useCallback(
      (_contentWidth: number, contentHeight: number) => {
        // 同步几何快照：metricsRef 平时只在滚动事件里更新，而「加载完成后自动续拉」
        // 是在不滚动的情况下读它的。不同步就会拿加载前的旧内容高做判定 —— 内容明明已经长高几屏，
        // 它却仍以为「离底很近」，于是连环续拉；反过来内容变短时又会漏判。
        metricsRef.current.contentH = contentHeight

        if (pendingRestoreRef.current == null) return
        if (contentHeight <= lastRestoreHeightRef.current) return
        runRestoreStep(contentHeight)
      },
      [runRestoreStep]
    )

    // 加载完成后自动续拉：只要用户仍站在触发区里（新内容还没把他推出去），就自己再请求下一页，
    // 免得「必须时刻滑动才会加载」。新一页通常让内容长高好几屏，会自然把触发区推开，
    // 所以这个续拉一般只跑一轮，不会把整份歌单一次拉完。
    // autoRefireCountRef 是兜底：万一某页返回空数据（长度不变），最多再续拉几次就停手，防死循环。
    const autoRefireCountRef = useRef(0)
    useEffect(() => {
      autoRefireCountRef.current = 0
    }, [currentList.length])
    useEffect(() => {
      if (currentList.length === 0) return
      const m = metricsRef.current
      if (m.viewportH === 0 || m.contentH === 0) return
      const stillInZone = m.contentH - m.offset - m.viewportH <= m.viewportH * END_SCROLL_TRIGGER_RATIO
      if (!stillInZone) return
      if (autoRefireCountRef.current >= AUTO_REFIRE_MAX) return
      autoRefireCountRef.current += 1
      handleLoadMore()
    }, [currentList.length, status, handleLoadMore])

    const list = useMemo(() => {
      const result = [...currentList]
      let whiteItemNum = result.length % rowInfo.num
      if (whiteItemNum > 0) whiteItemNum = rowInfo.num - whiteItemNum
      for (let i = 0; i < whiteItemNum; i++) {
        result.push({
          id: `white__${i}`,
          play_count: '',
          author: '',
          name: '',
          img: '',
          desc: '',
          // @ts-expect-error placeholder item has no source
          source: '',
        })
      }
      return result
    }, [currentList, rowInfo])

    const renderItem: FlatListType['renderItem'] = ({ item, index }) => {
      return (
        <ListItem
          item={item}
          index={index}
          width={rowInfo.width}
          pageScale={pageScale}
          showSource={showSource}
          onPress={onOpenDetail}
        />
      )
    }
    const getkey: FlatListType['keyExtractor'] = (item) => item.id
    const refreshControl = useMemo(
      () => (
        <RefreshControl
          colors={[theme['c-primary']]}
          refreshing={status == 'refreshing'}
          onRefresh={onRefresh}
        />
      ),
      [status, onRefresh, theme]
    )
    const footerComponent = useMemo(() => {
      let label: FooterLabel
      switch (status) {
        case 'refreshing':
          return null
        case 'loading':
          label = 'list_loading'
          break
        case 'end':
          label = 'list_end'
          break
        case 'error':
          label = 'list_error'
          break
        case 'idle':
          label = null
          break
      }
      return (
        <View style={{ width: '100%' }}>
          <Footer label={label} onLoadMore={handleLoadMore} />
        </View>
      )
    }, [handleLoadMore, status])

    return (
      <View style={styles.container} onLayout={onLayout}>
        {width == 0 ? null : (
          <FlatList
            key={`songlist_grid_${rowInfo.num}`}
            ref={flatListRef}
            style={styles.list}
            columnWrapperStyle={{ justifyContent: 'space-evenly' }}
            numColumns={rowInfo.num}
            data={list}
            // 窗口只保留 8 屏。2 列下内容可达 30+ 屏，窗口若用默认 21 屏，则每滑动一格窗口整体平移、
            // 整个窗口（200+ 条目）都要重新出元素 —— JS 线程被占满，新进视口的格子来不及渲染就成了留白。
            windowSize={8}
            // 批量渲染量提到 14 行/批：窗口小之后靠这个保证快速滑动也能及时补齐内容
            maxToRenderPerBatch={14}
            // 批处理间隔从默认 50ms 收到 30ms：窗口跟随滚动更紧，减少「滑到还没渲染的区域就白屏」
            updateCellsBatchingPeriod={30}
            onScroll={
              onScroll
                ? (e) => {
                    handleScroll(e)
                    onScroll(e)
                  }
                : handleScroll
            }
            scrollEventThrottle={100}
            onScrollBeginDrag={handleScrollBeginDrag}
            onScrollEndDrag={handleScrollSettled}
            onMomentumScrollEnd={handleScrollSettled}
            onContentSizeChange={handleContentSizeChange}
            onEndReached={handleEndReached}
            // ⚠️ 关闭裁剪：Android 上 removeClippedSubviews 会依据「估算」的单元格位置裁剪原生视图，
            // 本网格是多列 + 可变行高（标题 1~2 行）且无 getItemLayout，估算偏差时会把仍在视口内的
            // 卡片整张裁掉（滑动时消失、回滑才出现）。渲染窗口已由 windowSize 限住，关掉代价很小。
            removeClippedSubviews={false}
            renderItem={renderItem}
            keyExtractor={getkey}
            onEndReachedThreshold={END_REACHED_RATIO}
            refreshControl={refreshControl}
            ListFooterComponent={footerComponent}
            contentContainerStyle={[styles.listContentContainer, { paddingBottom: bottomSafePadding }]}
          />
        )}
      </View>
    )
  }
)

type FooterLabel = 'list_loading' | 'list_end' | 'list_error' | null
const Footer = ({ label, onLoadMore }: { label: FooterLabel; onLoadMore: () => void }) => {
  const theme = useTheme()
  const t = useI18n()
  const handlePress = () => {
    if (label != 'list_error') return
    onLoadMore()
  }
  return label ? (
    <View>
      <Text onPress={handlePress} style={styles.footer} color={theme['c-font-label']}>
        {t(label)}
      </Text>
    </View>
  ) : null
}

const styles = createStyle({
  container: {
    flex: 1,
    overflow: 'hidden',
  },
  list: {
    flex: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
  // 底部留出悬浮迷你播放器的高度，避免最后一张歌单卡片被胶囊盖住点不到
  listContentContainer: {},
  footer: {
    textAlign: 'center',
    padding: 10,
  },
})
