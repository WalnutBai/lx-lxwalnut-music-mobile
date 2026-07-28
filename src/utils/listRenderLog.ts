import { Dimensions } from 'react-native'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'

const VL_VERSION = 'v10_260728'  // 每次修改代码时更新此版本号，日志自带时间戳

// 列表渲染诊断 store
// 用途：定位「仅渲染 12 首 / 必须手动播放或滚动才加载剩余」这类 VirtualizedList 首屏窗口卡死问题。
// 核心思路：patch 住 VirtualizedList 的 prototype 内部方法，抓取决定渲染窗口的全部私有状态
// （visibleLength / contentLength / offset / cellsAroundViewport.first/last / hiPri 决策 / 立即还是延迟批处理），
// 连同我们自己的容器 onLayout 宽高、getItemLayout 长度、initialNumToRender 等，一并输出，
// 让“为什么卡在 12 项”可被直接定位，而不是只看到一个数字。

export interface VLSnapshotCall {
  t: number
  first: number
  last: number
  visibleLength: number
  contentLength: number
  offset: number
  hiPri: boolean
  immediate: boolean // true=hiPri 路径立即执行 _updateCellsToRender；false=走 InteractionManager 延迟批处理
  hasGL?: boolean // getItemLayout 是否存在
  dataLen?: number // 数据量
}

export interface VLCommit {
  t: number
  first: number
  last: number
  visibleLength: number
  contentLength: number
  offset: number
}

export interface ListRenderDiagnostic {
  id: number
  time: string
  listId: string
  source: string
  shouldRender: number
  actuallyRendered: number
  initialNumToRender: number
  abnormal: boolean
  reason: string
  // —— 详细证据（用于软件内/Debug 面板逐字段查看）——
  containerWidth: number
  containerHeight: number
  vl: {
    visibleLength: number
    contentLength: number
    offset: number
    averageCellLength: number
  }
  config: {
    windowSize: number
    maxToRenderPerBatch: number
    getItemLayoutLength: number
    hasGetItemLayout: boolean
  }
  scheduleCalls: number
  onLayoutDetected: boolean
  commits: VLCommit[]
  scheduleLog: VLSnapshotCall[]
  timeline: { t: number; event: string }[]
}

const MAX_BUFFER = 200
const buffer: ListRenderDiagnostic[] = []
const subscribers = new Set<(list: ListRenderDiagnostic[]) => void>()
let nextId = 1
let lastListId = ''
// 已完结的列表（fully rendered 后不再重复 finalize）
const finalizedLists = new Set<string>()

interface TrackState {
  shouldRender: number
  renderedMax: number
  layoutFired: boolean
  containerWidth: number
  containerHeight: number
  initialNumToRender: number
  context: Record<string, any>
}

const trackState = new Map<string, TrackState>()

// —— VirtualizedList 内部快照（全局，beginListLoad 时重置，只记录当前聚焦列表的生命周期）——
const currentVLSnap = {
  scheduleCalls: 0,
  commits: [] as VLCommit[],
  scheduleLog: [] as VLSnapshotCall[],
  onLayoutDetected: false,
  lastVisibleLength: 0,
  timeline: [] as { t: number; event: string }[],
  activeListId: '',
  _lastSig: '', // 用于 VL 状态变化检测
}

export const isListRenderLogEnabled = (): boolean =>
  !!settingState.setting['common.isEnableListRenderLog']

export const clearListRenderLog = () => {
  buffer.length = 0
  finalizedLists.clear()
  notify()
}

export const getListRenderLog = (): ListRenderDiagnostic[] => buffer.slice().reverse()

export const subscribeListRenderLog = (cb: (list: ListRenderDiagnostic[]) => void) => {
  subscribers.add(cb)
  return () => {
    subscribers.delete(cb)
  }
}

function notify() {
  const snap = buffer.slice().reverse()
  for (const cb of subscribers) cb(snap)
}

// —— 安装 VirtualizedList 内部 spy ——
let spyInstalled = false

// v9：通用 contentLength 兜底推导。有 getItemLayout 用末项(offset+length)；
// 无 getItemLayout 时用运行时 _averageCellLength（滚动后真实存在）或 initialNumToRender×估算行高，
// 保证返回 >0，让 VirtualizedList.js:653 的 guard（contentLength<=0 即短路返回）通过。
function deriveContentLength(self: any, dataLen: number): number {
  const props = self.props
  if (props?.getItemLayout && dataLen > 0) {
    const frameN = props.getItemLayout(props.data, dataLen - 1)
    if (frameN && Number.isFinite(frameN.offset + frameN.length) && (frameN.offset + frameN.length) > 0)
      return frameN.offset + frameN.length
    const frame0 = props.getItemLayout(props.data, 0)
    if (frame0 && Number.isFinite(frame0.length) && frame0.length > 0)
      return frame0.length * dataLen
  }
  const avg = self._averageCellLength || 0
  if (avg > 0 && dataLen > 0) return avg * dataLen
  const init = Number.isFinite(props?.initialNumToRender) ? props.initialNumToRender : 12
  if (dataLen > 0) return Math.max(init, dataLen) * 70
  return 0
}

// v9：App 启动即尝试安装补丁（index.js 顶层 import 触发本模块，执行到此即装），
// 确保任意列表（含未调用 beginListLoad 的搜索/歌单广场/相似歌手等）渲染前已全局生效。
// 若 RN 此刻尚未就绪（极少），installVLSpy 内部会安全跳过，延迟到首次 beginListLoad 再装。
try { installVLSpy() } catch { /* ignore */ }

function installVLSpy() {
  void 0 && log.warn(`[VL Diag ${VL_VERSION}] installVLSpy called, spyInstalled=${spyInstalled}`)
  if (spyInstalled) return
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN = require('react-native')
    const proto = (RN as any).VirtualizedList?.prototype
    if (!proto) {
      void 0 && log.warn(`[VL Diag ${VL_VERSION}] proto NOT FOUND (RN.VirtualizedList?.prototype is null), will retry next beginListLoad`)
      return // 没拿到 proto 时不锁死，下次 beginListLoad 再试
    }
    void 0 && log.warn(`[VL Diag ${VL_VERSION}] proto OK, installing patches`)


    // componentDidUpdate：每次列表提交后读取最终窗口与可视高度（看 last 是否超过 12），并实时更新诊断数字
    const origCDU = proto.componentDidUpdate
    if (typeof origCDU === 'function') {
      proto.componentDidUpdate = function (...args: any[]) {
        try {
          const m = this._scrollMetrics || {}
          const cav = this.state?.cellsAroundViewport || { first: -1, last: -1 }
          const vl = m.visibleLength || 0
          currentVLSnap.commits.push({
            t: Date.now(),
            first: cav.first,
            last: cav.last,
            visibleLength: vl,
            contentLength: m.contentLength || 0,
            offset: m.offset || 0,
          })
          if (currentVLSnap.commits.length > 60) currentVLSnap.commits.shift()
          if (currentVLSnap.lastVisibleLength === 0 && vl > 0) {
            currentVLSnap.onLayoutDetected = true
            currentVLSnap.timeline.push({ t: Date.now(), event: `onLayout 使 visibleLength 由 0 变为 ${vl}` })
          }
          currentVLSnap.lastVisibleLength = vl
          // 实时更新诊断 buffer 中对应条目的实际渲染数（滚动时数字自动上涨）
          updateLiveDiagnostic()
        } catch { /* ignore */ }
        return origCDU.apply(this, args)
      }
    }
    if (typeof origCDU === 'function') void 0 && log.warn(`[VL Diag ${VL_VERSION}] CDU spy installed`)

    // _scheduleCellsToRenderUpdate：触发器 + hiPri 决策 + 立即/延迟批处理
    const origSched = proto._scheduleCellsToRenderUpdate
    if (typeof origSched === 'function') {
      proto._scheduleCellsToRenderUpdate = function (...args: any[]) {
        try {
          const m = this._scrollMetrics || {}
          const cav = this.state?.cellsAroundViewport || { first: -1, last: -1 }
          const itemCount = this.props?.data?.length ?? 0
          const visibleLength = m.visibleLength || 0
          const offset = m.offset || 0
          // VL 状态日志：首次全打，后续仅变化时打（避免淹日志）
          const stateSig = `${visibleLength}|${m.contentLength || 0}|${cav.first}|${cav.last}`
          if (currentVLSnap.scheduleCalls === 0 || stateSig !== currentVLSnap._lastSig) {
            const cavData = { first: cav.first, last: cav.last }
            const vlState = { visibleLength, contentLength: m.contentLength || 0, offset, itemCount, hasGL: !!this.props?.getItemLayout }
            void 0 && log.warn(`[VL Diag ${VL_VERSION}] VL state call#${currentVLSnap.scheduleCalls + 1} cav=${JSON.stringify(cavData)} ${JSON.stringify(vlState)}`)
          }
          currentVLSnap._lastSig = stateSig
          let hiPri = false
          if (cav.first > 0) {
            const distTop = offset - (this.__getFrameMetricsApprox(cav.first, this.props)?.offset ?? 0)
            hiPri = distTop < 0
          }
          if (!hiPri && cav.last >= 0 && cav.last < itemCount - 1) {
            const distBottom =
              (this.__getFrameMetricsApprox(cav.last, this.props)?.offset ?? 0) - (offset + visibleLength)
            hiPri = distBottom < 0
          }
          const immediate = hiPri && !!(this._averageCellLength || this.props.getItemLayout)

          // —— 修复补丁：#2 在 _scheduleCellsToRenderUpdate spy 中双修 visibleLength + contentLength ——
          // VisibleizedList.js:653 guard: if (visibleLength <= 0 || contentLength <= 0) 双条件 OR 短路。
          // 这里在每次调度触发时从 getItemLayout 推导两值并写入 _scrollMetrics。
          const schedM = this._scrollMetrics
          // v10: 在 _onScroll(事件回调/非刷新窗口)上下文预先缓存 props 引用到实例字段 this._vlCache。
          // 供 #1(_adjustCellsAroundViewport) 在 React 刷新期间安全读取，避免刷新中直接访问 this.props
          // 触发 "this.props should not be accessed during state updates" 崩溃（Invariant Violation, TaskQueue）。
          try {
            ;(this as any)._vlCache = {
              dataLen: this.props?.data?.length ?? 0,
              getItemLayout: this.props?.getItemLayout,
              data: this.props?.data,
              averageCellLength: this._averageCellLength || 0,
              initialNumToRender: Number.isFinite((this as any).props?.initialNumToRender) ? (this as any).props.initialNumToRender : 12,
            }
          } catch { /* ignore */ }
          if (schedM) {
            const dataLen = this.props?.data?.length ?? 0
            if (dataLen > 0) {
              let didFix = false
              // 1) contentLength 通用兜底：有/无 getItemLayout 都能恢复 >0（无则用 _averageCellLength 或 initialNumToRender×估算）
              if (!(schedM.contentLength > 0)) {
                const derived = deriveContentLength(this, dataLen)
                if (derived > 0) {
                  schedM.contentLength = derived
                  didFix = true
                }
              }
              // 2) visibleLength：undefined 或 0 → 给估计值 650
              if (!(schedM.visibleLength > 0)) {
                schedM.visibleLength = 650
                didFix = true
              }
              // 3) offset：异常大于 contentLength → 置 0（避免 distanceFromEnd 负值阻止 _adjustCellsAroundViewport 展开）
              if (schedM.offset > schedM.contentLength && schedM.contentLength > 0) {
                schedM.offset = 0
                didFix = true
              }
              if (didFix) {
                const msg2 = `[VL Fix ${VL_VERSION}] schedule: visibleLength→${schedM.visibleLength} contentLength→${schedM.contentLength} (${dataLen} items)`
                void 0 && log.warn(msg2)
                currentVLSnap.timeline.push({ t: Date.now(), event: msg2 })
                // 强制立即执行 _updateCellsToRender，跳过 batcher 延迟（修正后的 contentLength 在延迟期间会被 _onScroll 再次覆写为 0）。
                // 每次 didFix（归零被纠正）且尚未完全展开(cav.last<dataLen-1)即强制展开；一旦展开完成不再强制，无死循环。
                if (
                  dataLen > 0 &&
                  cav.last < dataLen - 1 &&
                  typeof (this as any)._updateCellsToRender === 'function'
                ) {
                  const forceMsg = `[VL Fix ${VL_VERSION}] forcing immediate _updateCellsToRender (skip batcher delay)`
                  void 0 && log.warn(forceMsg)
                  currentVLSnap.timeline.push({ t: Date.now(), event: forceMsg })
                  ;(this as any)._updateCellsToRender()
                }
              }
            } else if (dataLen > 0 && !(schedM.visibleLength > 0)) {
              schedM.visibleLength = 650
              const msg2 = `[VL Fix ${VL_VERSION}] schedule: visibleLength=0→650 (no data, ${dataLen} items)`
              void 0 && log.warn(msg2)
              currentVLSnap.timeline.push({ t: Date.now(), event: msg2 })
            }
          }

          currentVLSnap.scheduleCalls++
          currentVLSnap.scheduleLog.push({
            t: Date.now(),
            first: cav.first,
            last: cav.last,
            visibleLength: m.visibleLength || 0,
            contentLength: m.contentLength || 0,
            offset,
            hiPri,
            immediate,
            hasGL: !!this.props?.getItemLayout,
            dataLen: itemCount,
          })
          if (currentVLSnap.scheduleLog.length > 60) currentVLSnap.scheduleLog.shift()
        } catch { /* ignore */ }
        return origSched.apply(this, args)
      }
    }
    if (typeof origSched === 'function') void 0 && log.warn(`[VL Diag ${VL_VERSION}] Schedule spy installed`)

    // —— 修复补丁：#1 _adjustCellsAroundViewport：通用修 visibleLength + contentLength（有/无 getItemLayout 都修）——
    // v10: 必须在 React 刷新(flush)窗口内执行，因此绝不能读 this.props（会触发 invariant 崩溃）。
    // 改用 #2 在 _onScroll 中预存的 this._vlCache（实例自有字段，非 this.props getter）；props 参数亦安全可用。
    const origAdjust = proto._adjustCellsAroundViewport
    if (typeof origAdjust === 'function') {
      proto._adjustCellsAroundViewport = function (props: any, cav: any, psc: any) {
        const m = this._scrollMetrics
        if (m) {
          let didFix = false
          // v10: 优先用缓存，避免刷新窗口内读 this.props；缓存缺失时回退 props 参数（等价对象，非 getter）
          const cache = (this as any)._vlCache
          const dataLen = (cache?.dataLen ?? props.data?.length) ?? 0
          if (dataLen > 0) {
            if (!(m.contentLength > 0)) {
              // 用缓存推导 contentLength（有/无 getItemLayout 均 >0），全程不触碰 this.props
              let derived = 0
              const gl = cache?.getItemLayout
              const data = cache?.data
              if (gl && data) {
                const frameN = gl(data, dataLen - 1)
                if (frameN && Number.isFinite(frameN.offset + frameN.length) && (frameN.offset + frameN.length) > 0) derived = frameN.offset + frameN.length
                else { const frame0 = gl(data, 0); if (frame0 && Number.isFinite(frame0.length) && frame0.length > 0) derived = frame0.length * dataLen }
              }
              if (derived <= 0) { const avg = cache?.averageCellLength || 0; if (avg > 0) derived = avg * dataLen }
              if (derived <= 0) { const init = cache?.initialNumToRender || 12; derived = Math.max(init, dataLen) * 70 }
              if (derived > 0) { m.contentLength = derived; didFix = true }
            }
            if (!(m.visibleLength > 0)) {
              m.visibleLength = 650
              didFix = true
            }
            // 3) offset：异常大于 contentLength → 置 0（避免 distanceFromEnd 负值阻止展开）
            if (m.offset > m.contentLength && m.contentLength > 0) {
              m.offset = 0
              didFix = true
            }
            if (didFix) {
              const msg = `[VL Fix ${VL_VERSION}] adjust: visibleLength→${m.visibleLength} contentLength→${m.contentLength} (${dataLen} items)`
              void 0 && log.warn(msg)
              currentVLSnap.timeline.push({ t: Date.now(), event: msg })
            }
          }
        }
        return origAdjust.apply(this, arguments)
      }
    }
    if (typeof origAdjust === 'function') void 0 && log.warn(`[VL Diag ${VL_VERSION}] Adjust patch installed`)

    // —— 修复补丁：#3 _onScroll（保险层）——
    // 注意：RN 0.73 的 _onScroll 是 class field（VirtualizedList.js:1689 `_onScroll = (e) => {...}`），
    // 绑定在实例上、不在 prototype，故 proto._onScroll 大多为 undefined，typeof 判断为 false 时自动跳过、无副作用。
    // 真正闭环由 #1(_adjust) + #2(_schedule) 承担：_onScroll 写 contentLength=0 后会在末尾（VirtualizedList.js:1761）
    // 调用 _scheduleCellsToRenderUpdate，触发 #2 纠正并强制展开。此处仅在部分 RN 版本 _onScroll 仍可 patch 时作额外保险。
    const origOnScroll = proto._onScroll
    if (typeof origOnScroll === 'function') {
      proto._onScroll = function (e: any) {
        const ret = origOnScroll.apply(this, arguments as any)
        try {
          const m = this._scrollMetrics
          if (m && m.contentLength <= 0 && this.props && typeof this.props.getItemLayout === 'function') {
            const data = this.props.data
            const itemCount = data?.length ?? 0
            if (itemCount > 0) {
              const frame0 = this.props.getItemLayout(data, 0)
              if (frame0 && Number.isFinite(frame0.length) && frame0.length > 0) {
                const correctLen = frame0.length * itemCount
                if (correctLen > 0) {
                  m.contentLength = correctLen
                  const msg = `[VL Fix ${VL_VERSION}] onScroll: contentLength→${correctLen} (${itemCount} items × getItemLayout)`
                  void 0 && log.warn(msg)
                  currentVLSnap.timeline.push({ t: Date.now(), event: msg })
                }
              }
            }
          }
        } catch { /* ignore patch error */ }
        return ret
      }
    }
    if (typeof origOnScroll === 'function') void 0 && log.warn(`[VL Diag ${VL_VERSION}] OnScroll patch installed`)

    spyInstalled = true
    void 0 && log.warn(`[VL Diag ${VL_VERSION}] ALL patches installed, spyInstalled=true`)
  } catch (e) {
    void 0 && log.warn(`[VL Diag ${VL_VERSION}] installVLSpy threw: ${e instanceof Error ? e.message : String(e)}`)
  }
}

// 列表开始加载：重置追踪状态与内部快照
export const beginListLoad = (
  listId: string,
  shouldRender: number,
  context: Record<string, any> = {},
) => {
  void 0 && log.warn(`[VL Diag ${VL_VERSION}] beginListLoad listId=${listId} items=${shouldRender} source=${context.source || '?'}`)
  lastListId = listId
  currentVLSnap.scheduleCalls = 0
  currentVLSnap.commits = []
  currentVLSnap.scheduleLog = []
  currentVLSnap.onLayoutDetected = false
  currentVLSnap.lastVisibleLength = 0
  currentVLSnap.timeline = []
  currentVLSnap.forceUpdateTriggered = false
  currentVLSnap.activeListId = listId
  trackState.set(listId, {
    shouldRender,
    renderedMax: 0,
    layoutFired: false,
    containerWidth: 0,
    containerHeight: 0,
    initialNumToRender: context.initialNumToRender ?? 12,
    context,
  })
  finalizedLists.delete(listId)
  installVLSpy()
}

// 每次 renderItem 调用时上报已渲染的最大索引（+1 即实际渲染数量）
export const trackRenderItem = (listId: string, index: number) => {
  const s = trackState.get(listId)
  if (s) s.renderedMax = Math.max(s.renderedMax, index + 1)
}

// 容器量出真实宽高时调用（width/height 都记录，供计算逻辑排查）
export const reportListLayout = (listId: string, width: number, height: number) => {
  const s = trackState.get(listId)
  if (s && !s.layoutFired) {
    void 0 && log.warn(`[VL Diag ${VL_VERSION}] reportListLayout listId=${listId} width=${width} height=${height} (first layout)`)
    s.layoutFired = true
    s.containerWidth = width
    s.containerHeight = height
  }
}

// 实时更新诊断：每次 VirtualizedList componentDidUpdate 提交后，原地更新 buffer 最末条目的
// 实际渲染数、VL 指标等，让 DebugPanel / 查看日志的展示数字随滚动自动上涨。
function updateLiveDiagnostic() {
  const lid = currentVLSnap.activeListId
  if (!lid) return
  const s = trackState.get(lid)
  if (!s || s.shouldRender <= 0) return
  const lastCommit = currentVLSnap.commits[currentVLSnap.commits.length - 1]
  if (!lastCommit) return
  // 从末尾往前找同一 listId 的最新诊断条目，原地更新
  for (let i = buffer.length - 1; i >= 0; i--) {
    const entry = buffer[i]
    if (entry.listId === lid) {
      entry.actuallyRendered = s.renderedMax
      entry.vl.visibleLength = lastCommit.visibleLength
      entry.vl.contentLength = lastCommit.contentLength
      entry.vl.offset = lastCommit.offset
      entry.scheduleCalls = currentVLSnap.scheduleCalls
      entry.onLayoutDetected = currentVLSnap.onLayoutDetected
      notify()
      break
    }
  }
  // 全部渲染完毕 → 落盘最终诊断（首次到达时只跑一次）
  const renderedTotal = s.renderedMax
  if (renderedTotal >= s.shouldRender && !finalizedLists.has(lid)) {
    finalizedLists.add(lid)
    settleCheck(lid, { stage: 'final@scroll_complete' })
  }
}
// 手动重新检测最近一次列表
export const recheckLast = () => {
  if (lastListId) settleCheck(lastListId, { manual: true })
}

// —— 根据抓取到的全部证据，生成“为什么失败”的结论 ——
function buildReason(
  shouldRender: number,
  actuallyRendered: number,
  s: TrackState,
  snap: typeof currentVLSnap,
): string {
  const lines: string[] = []
  const stuck = shouldRender > 12 && actuallyRendered <= 12
  if (!stuck) {
    lines.push(
      `渲染流程正常：实际渲染=${actuallyRendered}，应渲染=${shouldRender}` +
        (actuallyRendered < shouldRender ? '（其余为滚动懒加载，属正常）' : ''),
    )
    return lines.join('\n')
  }

  lines.push(
    `【异常】应渲染 ${shouldRender} 首，但仅渲染 ${actuallyRendered} 首（初始窗口 initialNumToRender=${s.initialNumToRender}），未向后续展开。`,
  )

  // 1) 容器布局（我们自己的 View onLayout）
  lines.push(
    `① 容器 onLayout：width=${s.containerWidth || '未触发'}px, height=${s.containerHeight || '未触发'}px, 是否触发=${s.layoutFired}`,
  )

  // 2) VirtualizedList 内部指标（私有 _scrollMetrics / state）
  const lastCommit = snap.commits[snap.commits.length - 1]
  const firstCommit = snap.commits[0]
  if (lastCommit) {
    lines.push(
      `② VirtualizedList 末次提交：visibleLength=${lastCommit.visibleLength}, contentLength=${lastCommit.contentLength}, offset=${lastCommit.offset}, 窗口 first=${lastCommit.first}, last=${lastCommit.last}`,
    )
  } else {
    lines.push(`② VirtualizedList 无 componentDidUpdate 提交记录（列表可能从未真正挂载或数据为空）`)
  }

  // 3) 首帧 visibleLength 是否为 0 —— 卡死根因的关键
  const firstVisibleZero = firstCommit ? firstCommit.visibleLength <= 0 : true
  lines.push(
    `③ 首帧 visibleLength=${firstCommit ? firstCommit.visibleLength : '无提交'}（=0 时 → _adjustCellsAroundViewport 在 VirtualizedList.js:653 提前返回，窗口停在初始 ${s.initialNumToRender} 项）`,
  )

  // 4) onLayout 是否让 visibleLength 变 >0
  lines.push(
    `④ onLayout 是否使 visibleLength 变 >0：${snap.onLayoutDetected ? '是' : '否/未捕获'}；_scheduleCellsToRenderUpdate 共被调用 ${snap.scheduleCalls} 次`,
  )

  // 5) 触发器 hiPri / 延迟批处理
  const immediateCount = snap.scheduleLog.filter((c) => c.immediate).length
  const batchedCount = snap.scheduleLog.length - immediateCount
  lines.push(
    `⑤ 触发器：立即执行(hiPri)=${immediateCount} 次，延迟批处理(InteractionManager)=${batchedCount} 次`,
  )

  // 6) 窗口是否曾展开
  const expanded = snap.commits.some((c) => c.last > 12)
  lines.push(`⑥ 窗口是否曾展开超过 12 项：${expanded ? '是' : '否（始终卡在 12）'}`)

  // 7) 计算逻辑相关常量
  const cfg = s.context || {}
  lines.push(
    `⑦ 计算常量：windowSize=${cfg.windowSize ?? '?'}, maxToRenderPerBatch=${cfg.maxToRenderPerBatch ?? '?'}, getItemLayout.length=${cfg.getItemLayoutLength ?? ITEM_HEIGHT_FALLBACK}, initialNumToRender=${s.initialNumToRender}`,
  )

  // 8) contentLength 分析（新：从日志证据确定根因）
  const lastCL = lastCommit?.contentLength ?? 0
  lines.push(
    `⑧ contentLength=${lastCL}（` +
      (
        lastCL <= 0
          ? '≤0 → VirtualizedList.js:653 短路 `contentLength <= 0 || visibleLength <= 0`，返回 cellsAroundViewport 不改，窗口停在 initialNumToRender 永不展开'
          : '>0 → 满足展开条件'
      ) +
      '）',
  )

  // 9) 最终结论
  if (firstVisibleZero && lastCL <= 0) {
    lines.push(
      `【结论】容器尚未完成布局（visibleLength=0），且 ScrollView 的 contentSize 报告为 0（contentLength=0）。VirtualizedList.js:653 双条件短路。数据 → setList → _updateCellsToRender 时 both=0 → 返回不变 → 永久卡 12。需播放/暂停等状态变更触发完整重渲染绕过此短路。`,
    )
  } else if (lastCL <= 0) {
    lines.push(
      `【结论】visibleLength=${lastCommit?.visibleLength}（>0，布局已完成），但 contentLength=0。` +
        `contentLength 来自 _onScroll(e.nativeEvent.contentSize)（行 1698）：` +
        `对于 getItemLayout 列表，ScrollView 实测 contentSize 在某些 Android 设备上被报告为 0，` +
        `_onScroll 每帧将 _scrollMetrics.contentLength 写回 0。` +
        `_adjustCellsAroundViewport 在 contentLength<=0 时短路（行 653），` +
        `不修改 cellsAroundViewport → 窗口永远卡在 initialNumToRender。` +
        `非布局时序问题，是 _onScroll 持续覆写 contentLength 与 guard 短路之间的竞态。` +
        `手动播放/暂停触发完整重渲染，在 contentLength>0 的瞬间执行 _adjustCellsAroundViewport 才展开。`,
    )
  } else if (expanded) {
    lines.push(
      `【结论】窗口曾展开，但最终仍只显示 12 —— 可能是 ListItem 的 memo 缓存或 extraData 未变化导致未重渲染，需排查 extraData / keyExtractor(playHistoryId) 稳定性。`,
    )
  } else {
    lines.push(`【结论】证据不足，需结合 timeline 与 commits 进一步分析。`)
  }
  return lines.join('\n')
}

const ITEM_HEIGHT_FALLBACK = 70

// 落盘检测：对比应渲染与实际渲染，生成详细诊断并写日志
export const settleCheck = (listId: string, extraContext: Record<string, any> = {}) => {
  const s = trackState.get(listId)
  if (!s) return
  const shouldRender = s.shouldRender
  const actuallyRendered = s.renderedMax
  if (shouldRender <= 0) return

  const lastCommit = currentVLSnap.commits[currentVLSnap.commits.length - 1]
  const cfg = s.context || {}
  const stuck = shouldRender > 12 && actuallyRendered <= 12
  const abnormal = stuck

  const reason = buildReason(shouldRender, actuallyRendered, s, currentVLSnap)

  const diag: ListRenderDiagnostic = {
    id: nextId++,
    time: new Date().toLocaleString(),
    listId,
    source: cfg.source ?? '',
    shouldRender,
    actuallyRendered,
    initialNumToRender: s.initialNumToRender,
    abnormal,
    reason,
    containerWidth: s.containerWidth,
    containerHeight: s.containerHeight,
    vl: {
      visibleLength: lastCommit?.visibleLength ?? 0,
      contentLength: lastCommit?.contentLength ?? 0,
      offset: lastCommit?.offset ?? 0,
      averageCellLength: 0,
    },
    config: {
      windowSize: cfg.windowSize ?? 0,
      maxToRenderPerBatch: cfg.maxToRenderPerBatch ?? 0,
      getItemLayoutLength: cfg.getItemLayoutLength ?? ITEM_HEIGHT_FALLBACK,
      hasGetItemLayout: true,
    },
    scheduleCalls: currentVLSnap.scheduleCalls,
    onLayoutDetected: currentVLSnap.onLayoutDetected,
    commits: currentVLSnap.commits.slice(),
    scheduleLog: currentVLSnap.scheduleLog.slice(),
    timeline: currentVLSnap.timeline.slice(),
  }

  if (isListRenderLogEnabled()) {
    buffer.push(diag)
    if (buffer.length > MAX_BUFFER) buffer.shift()
    const summary =
      `[列表渲染诊断] ${abnormal ? '异常' : '正常'} listId=${listId} source=${diag.source}\n` +
      `应渲染=${shouldRender} 实际渲染=${actuallyRendered} initialNumToRender=${s.initialNumToRender}\n` +
      `容器 width=${s.containerWidth || '?'} height=${s.containerHeight || '?'}\n` +
      `VL.visibleLength=${diag.vl.visibleLength} contentLength=${diag.vl.contentLength} offset=${diag.vl.offset}\n` +
      `scheduleCalls=${currentVLSnap.scheduleCalls} onLayoutDetected=${currentVLSnap.onLayoutDetected}\n` +
      `commits(last=${lastCommit ? lastCommit.last : '?'}) scheduleLog条数=${currentVLSnap.scheduleLog.length}\n` +
      `windowSize=${diag.config.windowSize} maxToRenderPerBatch=${diag.config.maxToRenderPerBatch} getItemLayout.length=${diag.config.getItemLayoutLength}\n` +
      `---- 失败原因 ----\n${reason}\n` +
      `---- 时间线 ----\n${currentVLSnap.timeline.map((e) => `${new Date(e.t).toLocaleTimeString()} ${e.event}`).join('\n') || '(空)'}`
    void 0 && log.warn(summary)
    notify()
  }
}
