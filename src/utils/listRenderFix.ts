//
//
//
//
//

let installed = false

function deriveContentLength(self: any, dataLen: number): number {
  const props = self.props
  if (props?.getItemLayout && dataLen > 0) {
    const frameN = props.getItemLayout(props.data, dataLen - 1)
    if (
      frameN &&
      Number.isFinite(frameN.offset + frameN.length) &&
      frameN.offset + frameN.length > 0
    )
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
          try {
            ;(this as any)._vlCache = {
              dataLen: this.props?.data?.length ?? 0,
              getItemLayout: this.props?.getItemLayout,
              data: this.props?.data,
              averageCellLength: this._averageCellLength || 0,
              initialNumToRender: Number.isFinite((this as any).props?.initialNumToRender)
                ? (this as any).props.initialNumToRender
                : 12,
            }
          } catch {
            /* ignore */
          }
          if (schedM) {
            const dataLen = this.props?.data?.length ?? 0
            if (dataLen > 0) {
              let didFix = false
              if (!(schedM.contentLength > 0)) {
                const derived = deriveContentLength(this, dataLen)
                if (derived > 0) {
                  schedM.contentLength = derived
                  didFix = true
                }
              }
              if (!(schedM.visibleLength > 0)) {
                schedM.visibleLength = 650
                didFix = true
              }
              if (didFix) {
                const cav = this.state?.cellsAroundViewport || { first: -1, last: -1 }
                if (
                  dataLen > 0 &&
                  cav.last < dataLen - 1 &&
                  !(this as any)._hiPriInProgress &&
                  typeof (this as any)._updateCellsToRender === 'function'
                ) {
                  ;(this as any)._updateCellsToRender()
                }
              }
            }
          }
        } catch {
          /* ignore */
        }
        return origSched.apply(this, args)
      }
    }

    const origAdjust = proto._adjustCellsAroundViewport
    if (typeof origAdjust === 'function') {
      proto._adjustCellsAroundViewport = function (props: any, cav: any, psc: any) {
        const m = this._scrollMetrics
        if (m) {
          const cache = (this as any)._vlCache
          const dataLen = cache?.dataLen ?? props.data?.length ?? 0
          if (dataLen > 0) {
            if (!(m.contentLength > 0)) {
              let derived = 0
              const gl = cache?.getItemLayout
              const data = cache?.data
              if (gl && data) {
                const frameN = gl(data, dataLen - 1)
                if (
                  frameN &&
                  Number.isFinite(frameN.offset + frameN.length) &&
                  frameN.offset + frameN.length > 0
                )
                  derived = frameN.offset + frameN.length
                else {
                  const frame0 = gl(data, 0)
                  if (frame0 && Number.isFinite(frame0.length) && frame0.length > 0)
                    derived = frame0.length * dataLen
                }
              }
              if (derived <= 0) {
                const avg = cache?.averageCellLength || 0
                if (avg > 0) derived = avg * dataLen
              }
              if (derived <= 0) {
                const init = cache?.initialNumToRender || 12
                derived = Math.max(init, dataLen) * 70
              }
              if (derived > 0) m.contentLength = derived
            }
            if (!(m.visibleLength > 0)) m.visibleLength = 650
          }
        }
        return origAdjust.apply(this, arguments)
      }
    }

    installed = true
  } catch {
    /* ignore */
  }
}

try {
  install()
} catch {
  /* ignore */
}
