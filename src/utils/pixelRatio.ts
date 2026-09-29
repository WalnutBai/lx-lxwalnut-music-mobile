/**
 * Created by qianxin on 17/6/1.
 * Screen utility class
 * UI design baseline, iPhone 6
 * width:375
 * height:667
 */
import { PixelRatio } from 'react-native'
import { windowSizeTools } from './windowSizeTools'

const designWidth = 375.0
const designHeight = 667.0

let screenW = 0
let screenH = 0
let fontScale = PixelRatio.getFontScale()
let pixelRatio = PixelRatio.get()
let screenPxW = 0
let screenPxH = 0
let scale = 1

const recalc = () => {
  const size = windowSizeTools.getSize()
  screenW = size.width
  screenH = size.height
  if (screenW > screenH) {
    const temp = screenW
    screenW = screenH
    screenH = temp
  }
  fontScale = PixelRatio.getFontScale()
  pixelRatio = PixelRatio.get()
  screenPxW = PixelRatio.getPixelSizeForLayoutSize(screenW)
  screenPxH = PixelRatio.getPixelSizeForLayoutSize(screenH)

  const scaleW = screenPxW / designWidth
  const scaleH = screenPxH / designHeight
  scale = Math.min(scaleW, scaleH, 3.1)
}

windowSizeTools.onSizeChanged(() => recalc())
recalc()

/**
 * 设置text
 * @param size  px
 * @returns dp
 */
export function getTextSize(size: number) {
  // console.log('screenW======' + screenW)
  // console.log('screenPxW======' + screenPxW)
  let scaleWidth = screenW / designWidth
  let scaleHeight = screenH / designHeight
  // console.log(scaleWidth, scaleHeight)
  let scale = Math.min(scaleWidth, scaleHeight, 1.3)
  size = Math.floor((size * scale) / fontScale)
  // console.log(size)
  return size
}
export function setSpText(size: number) {
  return getTextSize(size) * global.lx.fontSize
}

/**
 * 与文字同档的等比缩放（同一 min(scaleW, scaleH, 1.3) 上限）：
 * - 图标尺寸：与文字缩放同步、比例不失衡；不除以 fontScale ——
 *   Icon 组件不像 Text 那样被系统字体倍率再放大，若除掉会让
 *   系统大字体用户的图标反而偏小。
 * - 卡片内部的水平布局尺寸（padding/margin/固定宽）：必须与文字
 *   同档，否则大 dp 宽设备上（scaleSizeW 顶到 3.1 倍而文字只有
 *   1.3 倍）固定开销会挤占文字空间导致截断。
 * @param size dp
 * @returns dp
 */
export function getIconSize(size: number) {
  let scaleWidth = screenW / designWidth
  let scaleHeight = screenH / designHeight
  let scale = Math.min(scaleWidth, scaleHeight, 1.3)
  return Math.floor(size * scale)
}

/**
 * 布局间距缩放（createStyle 自动变换专用，见 utils/tools.ts trasformeStyle）：
 * 与文字/图标同曲线 min(短边/375, 长边/667, 1.3)，再乘用户字体倍率。
 * 为什么不用 scaleSizeW/H：那两条基于「3.1 封顶的像素 scale ÷ 设备密度」，
 * 只在基准手机（未触顶时 scale/density ≡ 本曲线）上与文字倍率恰好相等；
 * 低密度大屏（车机 1646dp，density≈1.17）上间距倍率高达 ≈2.47，而文字只有
 ×1.3，全 App 间隙不成比例膨胀（09-29「搜索页间隙比手机大得多」的根因，
 * 也是此前各页「越调越大」的根因——页面系数叠在已膨胀的底子上二次放大）。
 * 本曲线在手机上逐像素不变（未触顶时与旧值数学恒等），车机间距倍率
 * 2.47 → 1.3，与文字/图标完全同步。
 */
export function getLayoutScale(size: number) {
  // global.lx 为运行时挂载的全局（类型声明缺失是既有基线问题），此处断言规避新增报错
  return getIconSize(size) * (global as unknown as { lx: { fontSize: number } }).lx.fontSize
}

/**
 * 在线歌单页整页等比缩放系数（基准 = 用户手机横屏实测窗口宽 869dp）：
 * - ≤ 基准的设备（含基准手机竖屏/横屏任何状态）恒为 1，界面与原状完全一致；
 * - 大于基准的车机/投屏按 W/869 放大，卡片、文字、图标、页头全部同乘，
 *   整页比例与基准手机一致。
 * @param width 当前窗口 dp 宽
 * @returns 缩放系数（≥1）
 */
export function getPageScale(width: number) {
  if (!width || width <= 869) return 1
  return width / 869
}

/**
 * 阻尼版整页缩放系数：取getPageScale超出1部分的一半。
 * 全量按 W/869 放大在车机上被反馈「过大」（小爱协同页/在线歌单卡片页），
 * 改用半量阻尼：k = 1 + (W/869 - 1) / 2
 * - ≤869dp 恒为 1（手机逐像素不变）；
 * - 车机 1646dp → 约 1.45（原来 1.89）。
 * @param width 当前窗口 dp 宽
 * @returns 缩放系数（≥1）
 */
export function getPageScaleSoft(width: number) {
  if (!width || width <= 869) return 1
  return 1 + (width / 869 - 1) / 2
}

/**
 * 底部播放器条缩放系数（二次阻尼）：在 getPageScaleSoft 基础上，
 * 对超出 1 的部分再取一半。车机 1646dp：全量 1.89 → 页面 1.45 → 底栏 ≈1.22。
 * 配套用法：封面/固定尺寸 = 原值 × 本系数；图标 = rawSize（getIconSize，
 * 1.3 封顶，跳过组件内部 3.1 封顶的 scaleSizeW）× 本系数，
 * 消除「图标/封面巨大、文字偏小」的比例失衡。
 * ≤869dp 恒为 1（手机逐像素不变）。
 * @param width 当前窗口 dp 宽
 * @returns 缩放系数（≥1）
 */
export function getPlayerBarScale(width: number) {
  const soft = getPageScaleSoft(width)
  return soft <= 1 ? 1 : 1 + (soft - 1) / 2
}

/**
 * 横屏播放详情页整页等比系数（连续函数，无封顶）：
 * 定标 = 基准手机横屏窗口 869×401dp。页面内所有尺寸 = 设计值 × 本系数，
 * 任何分辨率下整页比例与基准手机完全一致（09-29 用户要求：换 1920×1080、
 * 1440×1080 等任何分辨率都不得再出现「帧大字小/挤压」的混合比例）。
 * 基准手机上 min(W/869, H/401) = 1，乘 401/375 后恰等于该机各既有曲线
 * （scaleSizeW/H、getIconSize/getLayoutScale、setSpText 同取 min(短边/375,...)
 * = 401/375 ≈ 1.069）⇒ 手机逐像素不变。
 * @param width 当前窗口 dp 宽（横屏为长边）
 * @param height 当前窗口 dp 高
 */
export function getLandscapePageScale(width: number, height: number) {
  if (!width || !height) return 1
  return (Math.min(width / 869, height / 401) * 401) / 375
}

/**
 * 设置高度
 * @param size  px
 * @returns dp
 */
export function scaleSizeH(size: number) {
  // console.log(screenPxH / designHeight)
  // let scaleHeight = size * Math.min(screenPxH / designHeight, 3.1)
  let scaleHeight = size * scale
  size = Math.floor(scaleHeight / pixelRatio)
  return size * global.lx.fontSize
}

/**
 * 设置宽度
 * @param size  px
 * @returns dp
 */
export function scaleSizeW(size: number) {
  // console.log(screenPxW / designWidth)
  // let scaleWidth = size * Math.min(screenPxW / designWidth, 3.1)
  let scaleWidth = size * scale
  size = Math.floor(scaleWidth / pixelRatio)
  return size * global.lx.fontSize
}

export const scaleSizeWR = (size: number) => {
  return size * 2 - scaleSizeW(size)
}

export const scaleSizeHR = (size: number) => {
  return size * 2 - scaleSizeH(size)
}

export const scaleSizeAbsHR = (size: number) => {
  let scaleHeight = size * scale
  return size * 2 - Math.floor(scaleHeight / pixelRatio)
}
