import { requireNativeComponent, type NativeSyntheticEvent, type ViewProps } from 'react-native'

/**
 * 原生侧 `topBlurStateChange` 事件的实际取值。
 *
 * 注意这几个字符串是原生 `BlurBackdropViewManager.emitState()` 真正发出的值，
 * 与 prop 名无关：`native-enabled`（开启了真高斯）/ `image-fallback`（关掉了真高斯，
 * 由调用方自己用图片模糊兜底）/ `configured`（半径已下发）/ `cleared`（半径 <= 0）/
 * `drawn`（该层已实际完成一次绘制）。
 */
interface BlurState {
  state: 'native-enabled' | 'image-fallback' | 'configured' | 'cleared' | 'drawn'
  api: number
  /**
   * 该设备实际走的模糊算法：
   * - `rendereffect`：API 31+，RenderNode + RenderEffect，全硬件加速；
   * - `renderscript`：API 21–30，内容落成降采样 Bitmap 后交给 ScriptIntrinsicBlur。
   *
   * 真机排查「这台机器到底有没有用上真高斯」时直接看这个字段。
   */
  algorithm: 'rendereffect' | 'renderscript'
  radiusDp: number
  radiusPx: number
  /**
   * **全量重算的累计次数**（原生侧每跑一次「重录子树 + 跑高斯」自增一次；复用分支不增）。
   *
   * 为什么需要它：`drawn` 事件本身是限流上报的（原生侧 200ms 时间闸），**事件条数不等于
   * 重算次数**，所以「这段时间到底重算了几次」只能读这个计数器的差值，不能数条数。
   * 用途：M3（冻结期间 `drawCount` 不涨）/ M7（关闭态切歌 `drawCount` 是否上涨）。
   */
  drawCount?: number
  /**
   * 本次事件是**复用上一帧**（true）还是**真的重算了一遍**（false）。
   *
   * 用途：把「冻结生效」和「真在算」区分开 —— `reused=true` 且 `drawCount` 不涨才是冻结生效，
   * 只看 `state==='drawn'` 分不出这两件事。
   */
  reused?: boolean
}

interface BlurBackdropViewProps extends ViewProps {
  blurRadius: number
  trueGaussian?: boolean
  /**
   * 原生模糊的降采样系数 N（1–16，缺省 6）。
   *
   * 原生侧会把内容按 1/N 画进一个小尺寸 RenderNode，模糊半径同步除以 N 加在该节点上，
   * 最后整张放大 N 倍回绘 —— 有效半径仍等于 `blurRadius`，但卷积像素数降到 1/N²，
   * 同时「缩小→模糊→放大」自带低通，能抹掉大半径全分辨率模糊的振铃/色带。
   * 传 1 表示关闭降采样，退化成全分辨率模糊。
   */
  downsampleFactor?: number
  /**
   * 强制使用 RenderScript 路径（软件降级），即使设备支持 RenderEffect（API 31+）。
   * 用于性能对比测试。
   */
  forceRenderScript?: boolean
  /**
   * 冻结模糊重算。true 期间只要尺寸/半径不变，原生直接复用上一帧已糊好的结果，
   * 不再重录子树、不再重跑高斯 —— 给「上层正在做平移动画、背景内容本身不变」的场景用，
   * 典型是侧边栏抽屉开合：动画开始置 true，结束置 false（解冻会自动重画一帧）。
   * 默认 false，与原行为一致。
   */
  freezeBlur?: boolean
  onBlurStateChange?: (event: NativeSyntheticEvent<BlurState>) => void
}

export default requireNativeComponent<BlurBackdropViewProps>('BlurBackdropView')
