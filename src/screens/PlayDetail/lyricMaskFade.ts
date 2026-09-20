// 歌词页「封面主色」蒙版的过渡进度 —— 运行时状态，不落盘。
//
// 用途：只有竖屏有分页（横屏歌词常驻、不分页）。进歌词页时背景蒙版要换成「封面主色」档
// —— 蒙版五档按封面主色的色相/饱和度重染并整体压暗一档，最低那几档 alpha 最大，
// 于是底部变成「封面主色加深」，歌词从灰背景里浮出来；回到播放主页恢复用户原本的预设。
//
// ⚠️ 为什么是 0~1 的进度、而不是布尔开关（2026-09-20 改）：
// 布尔只能在 `onPageSelected`（翻页动画停稳）之后才翻转，蒙版色板于是**在页面停稳的那一刻硬切**；
// 而渐变 SVG 的 id 参与色板 hash、id 又被当作 React key（见 `GradientBackground` 的
// `makeGradientId`），色板一变整棵 `<Svg>` 就被卸载重建 —— 中间至少一帧没有蒙版，
// 表现为「从主页切歌词页时一闪一闪」。改成进度后，背景层预置两层蒙版
// （用户原色板 + 封面色板），滑动时只推进上层的不透明度：全程零重建、也不再等页面停稳。
//
// ⚠️ 为什么不直接改 `playDetail.bgMaskStyle`：那是**用户的持久化设置项**，切页时改写会存盘 ——
// 用户在设置面板里勾的「封面主色」会被覆盖（原本勾着的会被关掉），退出时停在歌词页还会残留。
// 这里只做**运行时覆盖**（经 `PageContent` 的 `maskStyleOverride`），不碰用户配置。
import { Animated } from 'react-native'

/**
 * 歌词页蒙版的过渡进度：0 = 播放主页（用户原色板），1 = 歌词页（封面主色）。
 *
 * 直接把这个 Animated.Value 交给背景层（`PageContent` → `GradientBackground`），
 * 由 `Animated.View` 的 opacity 消费 —— 走原生驱动，滑动过程中不产生 React 重渲染。
 */
export const lyricMaskFadeProgress = new Animated.Value(0)

let lastProgress = 0

export const setLyricMaskFadeProgress = (value: number) => {
  const next = value <= 0 ? 0 : value >= 1 ? 1 : value
  // 滚动回调每帧都来，值没动就别碰原生节点
  if (next === lastProgress) return
  lastProgress = next
  lyricMaskFadeProgress.setValue(next)
}

/**
 * 分页滚动 → 进度。
 *
 * `position` / `offset` 是 ViewPager2 的口径，已经是单调量，**两个方向都成立**：
 *
 *   `androidx.viewpager2.widget.ScrollEventAdapter.updateScrollEventValues()`
 *     values.mPosition = mLayoutManager.findFirstVisibleItemPosition();
 *     start = firstVisibleView.getLeft() - leftDecorations - mRecyclerView.getPaddingLeft();
 *     values.mOffsetPx = -start;                 // 恒 >= 0
 *     values.mOffset = sizePx == 0 ? 0 : mOffsetPx / sizePx;
 *
 * 即 `position` = **第一张可见页**（不是 mCurrentItem）、`offset` = 该页左缘偏离容器起点的比例。
 * 于是 `position + offset` 就是「视线当前落点」，从主页滑向歌词页时 0→1、反向时 1→0，
 * 两侧都连续、无跳变；与歌词页下标的距离取反即可 —— 对「歌词页在第 1 页还是第 2 页」
 * （有没有信息页）也成立。
 *
 * ⚠️ 真正的坑不在这个换算，而在**谁来写这个进度**：`onPageSelected` 的触发时机两个方向
 * 不对称（向后翻会在滑动刚起步就派发），用它去写进度会与跟手的本函数打架。详见
 * `Vertical/StyleOne.tsx` 里 `isScrollingRef` 的长注释。
 */
export const lyricMaskProgressFromScroll = (
  position: number,
  offset: number,
  lyricPageIndex: number
) => {
  const distance = Math.abs(position + offset - lyricPageIndex)
  return distance >= 1 ? 0 : 1 - distance
}
