import { useWindowSize } from '@/utils/hooks'
import { getLandscapePageScale } from '@/utils/pixelRatio'

/**
 * 横屏播放详情页整页等比缩放（见 getLandscapePageScale）：
 * 页面内所有尺寸 = 设计值 × 本页系数，任何分辨率下整页比例与
 * 基准手机（横屏 869×401dp）完全一致；基准手机上 s(v) 与既有各曲线
 * （scaleSizeW/H、getLayoutScale、setSpText）的取值逐值相等 ⇒ 手机逐像素不变。
 *
 * s(v) = Math.floor(v × k) × 用户字体倍率，与 scaleSizeW 的取整/字体倍率语义一致
 * （旧代码里 MAIN_SIZE=scaleSizeW(42) 在手机上 = floor(42×1.069) = 44）。
 */
export default function usePageScale() {
  const { width, height } = useWindowSize()
  const k = getLandscapePageScale(width, height)
  const s = (v: number) => Math.floor(v * k) * (global as unknown as { lx: { fontSize: number } }).lx.fontSize
  return { k, s }
}
