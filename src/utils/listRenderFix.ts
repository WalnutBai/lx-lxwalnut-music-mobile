// 列表渲染修复补丁：解决「播放时打开列表只渲染前 12 首、不展开」的问题。
//
// 根因：播放时歌词/进度动画频繁触发滚动事件处理(_onScroll)，每帧把内容总高度(contentLength)写成 0；
// VirtualizedList 的保护判断（VirtualizedList.js 中 `if (visibleLength <= 0 || contentLength <= 0)`
// 直接 return cellsAroundViewport）于是短路，渲染窗口永久卡在 initialNumToRender(12)。
//
// 修复：在 ① 窗口重算调度(_scheduleCellsToRenderUpdate) 与 ② 视口窗口调整(_adjustCellsAroundViewport)
// 两处用兜底值补齐 contentLength / visibleLength，并在 ① 中主动触发一次窗口重算。
//
// ⚠️ 历史教训（勿再引入）：早期版本在 ①、② 中**各有一句** `offset > contentLength → offset = 0` 兜底，
// 现已全部移除。该兜底对「可变行高 + 无 getItemLayout」列表（如下载管理）有害：contentLength 一旦<=0
// 被派生值接管，而派生值（avg×count，或 max(init,count)×70）会低估真实高度，用户下滑时 offset 合理
// 超过估算值就被强制归零 → 渲染窗口弹回顶部 → 整屏空白，上滑一点才恢复。
// 这正是「歌单划着划着突然消失 / 下载管理底部加载不出来 / 高分辨率下下面的列表加载不出来」三个症状的成因。
//
// 本补丁只做加法：只补齐 metrics、只主动重算窗口，**绝不改写 offset**，因此不会重现上述三个症状。
//
// 重要：补丁运行于 React 刷新窗口内，不得读写 this.props（会触发 invariant 崩溃），
// 相关引用需从 _vlCache（在滚动事件回调中预存）读取。

let installed = false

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

function install() {
  if (installed) return
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const RN = require('react-native')
    const proto = (RN as any).VirtualizedList?.prototype
    if (!proto) return

    const origSched = proto._scheduleCellsToRenderUpdate
    if (typeof origSched === 'function') {
      proto._scheduleCellsToRenderUpdate = function (...args: any[]) {
        try {
          const schedM = this._scrollMetrics
          // 预存 props 引用（此处运行于滚动事件回调，读 this.props 安全），供 _adjustCellsAroundViewport 在刷新期间安全使用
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
              if (!(schedM.contentLength > 0)) {
                const derived = deriveContentLength(this, dataLen)
                if (derived > 0) { schedM.contentLength = derived; didFix = true }
              }
              if (!(schedM.visibleLength > 0)) { schedM.visibleLength = 650; didFix = true }
              // 注意：此处**不复位 offset**。早期版本在此把 offset 归零，正是可变行高列表整屏空白的元凶。
              if (didFix) {
                const cav = this.state?.cellsAroundViewport || { first: -1, last: -1 }
                // 与 RN 自身的 hiPri 分支同款守卫（_hiPriInProgress 会在 componentDidUpdate 中复位），
                // 避免在 RN 已经直调过 _updateCellsToRender 的同一周期内重复重算。
                if (dataLen > 0 && cav.last < dataLen - 1 && !(this as any)._hiPriInProgress && typeof (this as any)._updateCellsToRender === 'function') {
                  ;(this as any)._updateCellsToRender()
                }
              }
            }
          }
        } catch { /* ignore */ }
        return origSched.apply(this, args)
      }
    }

    const origAdjust = proto._adjustCellsAroundViewport
    if (typeof origAdjust === 'function') {
      proto._adjustCellsAroundViewport = function (props: any, cav: any, psc: any) {
        const m = this._scrollMetrics
        if (m) {
          const cache = (this as any)._vlCache
          const dataLen = (cache?.dataLen ?? props.data?.length) ?? 0
          if (dataLen > 0) {
            if (!(m.contentLength > 0)) {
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
              if (derived > 0) m.contentLength = derived
            }
            if (!(m.visibleLength > 0)) m.visibleLength = 650
            // 注意：此处**不复位 offset**（同上，归零兜底已移除）。
          }
        }
        return origAdjust.apply(this, arguments)
      }
    }

    installed = true
  } catch { /* ignore */ }
}

try { install() } catch { /* ignore */ }
