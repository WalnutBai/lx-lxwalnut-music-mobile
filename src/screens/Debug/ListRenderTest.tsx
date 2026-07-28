/**
 * ListRenderTest —— 12 项渲染 bug 的复现 / 对比 Playground（仅用于调试，发版前删除）
 *
 * 背景：
 *   VirtualizedList._updateCellsToRender 在 visibleLength<=0（容器还没量出尺寸）时会
 *   信任 initialNumToRender(=12) 直接返回初始窗口、不再展开。窗口要从 12 撑开，
 *   只能靠 onLayout 之后的 _scheduleCellsToRenderUpdate —— 而这次调度是经
 *   Batchinator(50ms + InteractionManager.runAfterInteractions) 延迟的，在 home pager
 *   转场 / 登录态 JS 繁忙时可能被延迟甚至丢失 → 永久停在 12 项。
 *
 * 本页用法：
 *   1. 顶部切换 原版(buggy) / 修复版(fixed)
 *   2. 点「加载 30 条」：模拟异步数据在容器量出尺寸【之前】到达（setTimeout 50ms 注入）
 *   3. 容器默认在 800ms 后才量出尺寸（模拟 home pager 转场），制造 visibleLength=0 窗口
 *   4. 日志里会出现 [VLIST-SPY] 标记每次短路；修复版不应出现该日志
 *   5. 「永久卡死」开关：容器永远不给尺寸，用于确定性地观察 stuck 状态
 *   6. 「强制重渲染」：等价于用户点播放/暂停，观察是否能救活
 *
 * 如何挂载（临时，发版前还原）：
 *   在任意页面（如 src/screens/Home/index.tsx）的 return 里临时替换为 <ListRenderTest />
 *   或加一个 dev 入口按钮导航到此组件即可。
 */
import React, { useEffect, useRef, useState } from 'react'
import { View, Text, Button, FlatList, StyleSheet, Dimensions } from 'react-native'

const { height: SCREEN_H } = Dimensions.get('window')
const ITEM_HEIGHT = 70
const TOTAL = 30
const LAYOUT_DELAY = 800 // 模拟 home pager 转场：容器在 800ms 后才量出尺寸

// ---------------------------------------------------------------------------
// 插桩：监听 VirtualizedList 是否在 visibleLength=0 时短路
// ---------------------------------------------------------------------------
let patched = false
function installVListSpy() {
  if (patched) return
  patched = true
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const RN = require('react-native')
  const proto = RN.VirtualizedList?.prototype
  if (!proto || !proto._updateCellsToRender) {
    console.warn('[VLIST-SPY] 未找到 VirtualizedList._updateCellsToRender，插桩失败')
    return
  }
  const orig = proto._updateCellsToRender
  proto._updateCellsToRender = function (...args: any[]) {
    const v = this._scrollMetrics?.visibleLength
    if (v <= 0) {
      console.warn(
        `[VLIST-SPY] 短路! visibleLength=${v} → 信任 initialNumToRender, 窗口将停在 ~12 项`,
      )
    }
    return orig.apply(this, args)
  }
  console.log('[VLIST-SPY] 已安装')
}

// ---------------------------------------------------------------------------
// 行组件
// ---------------------------------------------------------------------------
function Row({ index, onMount }: { index: number; onMount: (i: number) => void }) {
  return (
    <View
      style={[styles.row, { height: ITEM_HEIGHT }]}
      onLayout={() => onMount(index)}
    >
      <Text style={styles.rowText}>Item #{index}</Text>
    </View>
  )
}

// ---------------------------------------------------------------------------
// Playground
// ---------------------------------------------------------------------------
export default function ListRenderTest() {
  const [mode, setMode] = useState<'buggy' | 'fixed'>('buggy')
  const [suppress, setSuppress] = useState(false) // 永久卡死：容器永远不给尺寸
  const [items, setItems] = useState<number[]>([])
  const [containerSized, setContainerSized] = useState(false)

  const mountedRef = useRef<Set<number>>(new Set())
  const [, forceTick] = useState(0)
  const rerenderRef = useRef(0)

  useEffect(() => {
    installVListSpy()
  }, [])

  // 模拟 home pager 转场：容器在 LAYOUT_DELAY 后才量出真实尺寸
  useEffect(() => {
    if (suppress) return
    const t = setTimeout(() => setContainerSized(true), LAYOUT_DELAY)
    return () => clearTimeout(t)
  }, [suppress, mode])

  // 切换模式时重置
  useEffect(() => {
    setItems([])
    setContainerSized(false)
    mountedRef.current.clear()
    forceTick((n) => n + 1)
  }, [mode])

  const load = () => {
    mountedRef.current.clear()
    forceTick((n) => n + 1)
    setItems([])
    // 模拟异步加载：数据在容器量出尺寸【之前】到达
    setTimeout(() => {
      setItems(Array.from({ length: TOTAL }, (_, i) => i))
    }, 50)
  }

  const forceRerender = () => {
    rerenderRef.current++
    setItems((prev) => [...prev]) // 等价用户点播放/暂停，触发 componentDidUpdate
  }

  const onRowMount = (i: number) => {
    mountedRef.current.add(i)
    forceTick((n) => n + 1)
  }

  // 修复版：FlatList 只在容器量出尺寸后才挂载（与 AlbumList 同模式）
  // 原版：FlatList 立即挂载（此时容器高度=0 → visibleLength=0）
  const showFlatList = mode === 'fixed' ? containerSized : true
  const containerHeight = containerSized ? SCREEN_H - 120 : 0

  const renderItem = ({ item }: { item: number }) => (
    <Row index={item} onMount={onRowMount} />
  )
  const keyExtractor = (item: number) => String(item)
  const getItemLayout = (_d: any, index: number) => ({
    length: ITEM_HEIGHT,
    offset: ITEM_HEIGHT * index,
    index,
  })

  return (
    <View style={styles.wrap}>
      <View style={styles.bar}>
        <Text style={styles.title}>12项 bug 复现台</Text>
        <Button
          title={mode === 'buggy' ? '当前: 原版(buggy)' : '当前: 修复版(fixed)'}
          onPress={() => setMode((m) => (m === 'buggy' ? 'fixed' : 'buggy'))}
        />
      </View>

      <View style={styles.bar}>
        <Button title="加载 30 条" onPress={load} />
        <Button title="强制重渲染" onPress={forceRerender} />
        <Button
          title={suppress ? '永久卡死: 开' : '永久卡死: 关'}
          onPress={() => setSuppress((s) => !s)}
        />
      </View>

      <View style={styles.status}>
        <Text>模式: {mode}</Text>
        <Text>容器已量尺寸: {containerSized ? '是' : '否'}</Text>
        <Text>
          已挂载行: {mountedRef.current.size} / {items.length || TOTAL}
        </Text>
        <Text>重渲染次数: {rerenderRef.current}</Text>
      </View>

      <View style={[styles.listContainer, { height: containerHeight }]}>
        {showFlatList && items.length > 0 ? (
          <FlatList
            style={styles.list}
            data={items}
            renderItem={renderItem}
            keyExtractor={keyExtractor}
            getItemLayout={getItemLayout}
            initialNumToRender={12}
            maxToRenderPerBatch={6}
            windowSize={10}
            // 修复版额外：onLayout 守卫已在“延迟挂载”层面实现，这里仅展示对比
          />
        ) : null}
      </View>

      <Text style={styles.hint}>
        看日志 [VLIST-SPY]：buggy 模式点「加载 30 条」应出现短路日志且「已挂载行」卡在
        12；fixed 模式不应出现短路日志，「已挂载行」应为 30。
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { flex: 1, paddingTop: 40, backgroundColor: '#fff' },
  bar: { flexDirection: 'row', justifyContent: 'space-around', padding: 8 },
  title: { fontSize: 16, fontWeight: 'bold', alignSelf: 'center' },
  status: { padding: 8, backgroundColor: '#f0f0f0' },
  listContainer: { width: '100%', overflow: 'hidden' },
  list: { flex: 1 },
  row: {
    justifyContent: 'center',
    paddingLeft: 16,
    borderBottomWidth: 1,
    borderColor: '#eee',
  },
  rowText: { fontSize: 16 },
  hint: { padding: 8, fontSize: 12, color: '#666' },
})
