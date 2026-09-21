import { memo, useEffect, useState } from 'react'
import { View, type ViewProps } from 'react-native'

/*
  「转场期间禁用自身触摸」的容器 —— 播放详情的 header / player 两个转场元素专用。

  ── 为什么需要它（2026-09-21 真机实证，别再删）────────────────────────────
  RNN 的共享元素 / 元素转场，会把带 nativeID 的 view 从原父容器里 removeView 出来，
  再挂到**窗口级 overlay** 上做入场动画（`TransitionAnimatorCreator.reparent` → `addToOverlay`）。
  播放详情页的两个容器 nativeID（`playDetail_header` / `playDetail_player`）正是转场元素
  （见 `config/constant.ts` 的 NAV_SHEAR_NATIVE_IDS 与 `navigation.ts` 的 push 动画配置），
  于是 push 之后的约 300ms 里，**这两个容器连同内部所有按钮都不在任何 ReactRootView 之内**。

  而 Android 的 RN 触摸分发在手指「按下」时会去测量被按组件的宿主视图
  （`Pressability._measureResponderRegion`），这一路上：
    NativeViewHierarchyManager.measure
      → RootViewUtil.getRootView:30
      → Assertions.assertCondition(next instanceof View)   ← 失败
  断言要求 parent 链上每一层都是 View；view 被挂到 overlay 后，parent 链最终走到 DecorView，
  再往上一层是 ViewRootImpl（**它是 ViewParent 但不是 View**）⇒ 断言失败 ⇒ 整个进程直接崩。
  （症状：`java.lang.AssertionError at RootViewUtil.getRootView`。
   只有「脱离到窗口级浮层、且不在任何 RootView 内」才会命中，正常页面/ RN Modal 都不会。）

  ⚠️ 必须设在**被 reparent 的那个 view 自己**身上：
  设在其祖先（详情页根 View、PageContent）上是无效的 —— 转场期间那个祖先已经不在 overlay
  的触摸路径上了，原生 hit-test 根本走不到它。
  ⚠️ 只挡几百毫秒，视觉零变化；转场结束后自动恢复，不影响正常交互。
*/

/** 与 push 转场时长（elementTransitions duration: 300ms）对齐，留一点余量 */
const GUARD_MS = 500

export default memo((props: ViewProps) => {
  const [guarded, setGuarded] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => setGuarded(false), GUARD_MS)
    return () => clearTimeout(timer)
  }, [])

  return <View {...props} pointerEvents={guarded ? 'none' : (props.pointerEvents ?? 'auto')} />
})
