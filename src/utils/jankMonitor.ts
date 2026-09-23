/**
 * 阻塞鉴别探针（三路心跳 + AppState）。
 *
 * 背景：RN Android 上 setInterval / requestAnimationFrame 都由 Choreographer 帧回调驱动，
 * UI 线程卡住时两者会一起饿死，仅靠单一 timer 心跳会把「UI 线程卡顿」误报成「JS 线程阻塞」。
 * react-native-background-timer 走原生线程，不依赖 Choreographer，可作为对照组。
 *
 * 判读方法（appState=active 前提下）：
 * - timer + raf 同时停、bgtimer 正常  → UI 线程（Choreographer）卡顿，JS 线程存活
 * - 三路全部停止                     → JS 线程被同步任务真正阻塞（或桥队列拥堵）
 * - appState=background              → timer/raf 停止是系统行为（后台暂停），不视为卡顿
 *
 * 同时导出 diagLog/diagTs 供各业务链路打细粒度时间戳，与 [JANK] 报告对照定位阻塞窗口。
 */
import { AppState } from 'react-native'
import BackgroundTimer from 'react-native-background-timer'

const HEARTBEAT_MS = 250
const REPORT_THRESHOLD = 700

const bootT0 = Date.now()

export const diagTs = () => `[+${Date.now() - bootT0}ms]`

export const diagLog = (tag: string, ...msgs: unknown[]) => {
  console.log(`[${tag}]`, diagTs(), ...msgs)
}

export const startJankMonitor = () => {
  let lastTimerBeat = Date.now()
  let lastBgBeat = Date.now()
  let lastRafBeat = Date.now()
  let appState = 'active'

  // 路线一：常规 JS 定时器（Choreographer 驱动）
  setInterval(() => {
    const now = Date.now()
    const lag = now - lastTimerBeat
    if (lag > REPORT_THRESHOLD) {
      console.log(
        `[JANK] ${diagTs()} timer stalled ~${lag}ms bgTimerLag=${now - lastBgBeat} rafLag=${now - lastRafBeat} appState=${appState}`
      )
    }
    lastTimerBeat = now
  }, HEARTBEAT_MS)

  // 路线二：原生线程定时器（不依赖 Choreographer）
  BackgroundTimer.setInterval(() => {
    const now = Date.now()
    const lag = now - lastBgBeat
    if (lag > REPORT_THRESHOLD) {
      console.log(`[JANK] ${diagTs()} bgtimer stalled ~${lag}ms appState=${appState}`)
    }
    lastBgBeat = now
  }, HEARTBEAT_MS)

  // 路线三：帧回调（Choreographer 驱动，直接反映 UI 线程帧间隔）
  const rafBeat = () => {
    const now = Date.now()
    const lag = now - lastRafBeat
    if (lag > REPORT_THRESHOLD) {
      console.log(`[JANK] ${diagTs()} raf stalled ~${lag}ms appState=${appState}`)
    }
    lastRafBeat = now
    requestAnimationFrame(rafBeat)
  }
  requestAnimationFrame(rafBeat)

  AppState.addEventListener('change', (state) => {
    appState = state
    diagLog('JANK', 'appState ->', state)
  })
}
