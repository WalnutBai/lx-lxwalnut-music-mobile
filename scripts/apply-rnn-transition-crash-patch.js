// 修复 RNN 导航动画在「控制器已销毁」时的崩溃。
//
// 崩溃形态（用户实机，2026-09-26 二次复现）：
//   java.lang.RuntimeException: Tried to create view after it has already been destroyed
//     at ViewController.getView(ViewController.java:214)
//     at ChildController.getView(ChildController.java:44)
//     at <协程 invokeSuspend>
//
// 机制（读 RNN 7.39.x 源码逐行核对）：
//   StackAnimator / ModalAnimator 的动画都跑在 GlobalScope.launch(Dispatchers.Main.immediate)
//   协程里，且多处先 `awaitRender()` / `transitionAnimatorCreator.create(...)`（suspend）挂起等待，
//   恢复后直接访问 `controller.view`。而 ViewController.getView() 在 `view == null && isDestroyed`
//   时直接抛 RuntimeException——即等待期间该控制器被销毁（快速连续返回、setStackRoot、
//   弹层秒开秒关等），协程恢复后照旧取视图 → 原生崩溃（JS 无法捕获）。
//
// 修法（两类）：
//   1. ExistingViewFinder.find()：root.view 用 try/catch 包住，销毁视同「找不到该视图」
//      返回 null（上层 .filter { it.isValid() } 本来就会跳过无效转场）。
//   2. StackAnimator / ModalAnimator 的每个协程入口 + 每个挂起点恢复之后，检查
//      isDestroyed：已销毁 = 动画无意义，直接走「动画立即结束」收尾（从 running 动画表
//      移除并调用 onAnimationEnd/listener.onEnd，保证导航命令正常完结，不悬挂 promise）。
//
// ⚠️ 本补丁改的是 node_modules 里 RNN 的 Kotlin 源码（RNN 由源码参与编译），
//    必须重新打包才在真机生效；由 package.json 的 postinstall 自动应用，重装依赖后不会丢。
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const RNN = path.join(
  ROOT,
  'node_modules',
  'react-native-navigation',
  'lib',
  'android',
  'app',
  'src',
  'main',
  'java',
  'com',
  'reactnativenavigation'
)
const MARKER = '[lx-x patch: apply-rnn-transition-crash-patch.js]'

if (!fs.existsSync(path.join(RNN, 'viewcontrollers', 'stack', 'StackAnimator.kt'))) {
  console.log('[rnn-transition-crash-patch] react-native-navigation 未安装，跳过。')
  process.exit(0)
}

function patchFile(relPath, replacements) {
  const target = path.join(RNN, relPath)
  const source = fs.readFileSync(target, 'utf8')
  if (source.includes(MARKER)) {
    console.log(`[rnn-transition-crash-patch] ${relPath} 已应用，跳过。`)
    return
  }
  let out = source
  for (const { from, to } of replacements) {
    if (!out.includes(from)) {
      console.warn(`[rnn-transition-crash-patch] ${relPath} 未找到预期片段，跳过该片段（RNN 版本可能已变更）：`)
      console.warn(`  ${from.split('\n')[0].trim()}`)
      continue
    }
    out = out.replace(from, to)
  }
  fs.writeFileSync(target, out, 'utf8')
  console.log(`[rnn-transition-crash-patch] ${relPath} 已打补丁。`)
}

// ---------------------------------------------------------------------------
// 1. ExistingViewFinder.kt —— 转场视图查找容忍「控制器已销毁」
// ---------------------------------------------------------------------------
patchFile(
  path.join('views', 'element', 'finder', 'ExistingViewFinder.kt'),
  [
    {
      from: `    override suspend fun find(root: ViewController<*>, nativeId: String) = suspendCoroutine<View?> { cont ->
        when (val view = ReactFindViewUtil.findView(root.view, nativeId)) {`,
      to: `    override suspend fun find(root: ViewController<*>, nativeId: String) = suspendCoroutine<View?> { cont ->
        // ${MARKER}
        // 控制器在「等待渲染」期间可能已被销毁，此时 root.view 会抛
        // RuntimeException("Tried to create view after it has already been destroyed")。
        // 视同「找不到该视图」返回 null：上层会把该转场判为无效并跳过，页面照常切换，不再崩溃。
        val rootView = try {
            root.view
        } catch (ignored: RuntimeException) {
            null
        }
        if (rootView == null) {
            cont.resume(null)
            return@suspendCoroutine
        }
        when (val view = ReactFindViewUtil.findView(rootView, nativeId)) {`,
    },
  ]
)

// ---------------------------------------------------------------------------
// 2. StackAnimator.kt —— push/pop 协程的销毁守卫
// ---------------------------------------------------------------------------
patchFile(
  path.join('viewcontrollers', 'stack', 'StackAnimator.kt'),
  [
    // 2a. animatePop 协程入口：from/to 任一已销毁 → 直接按「动画立即结束」收尾
    {
      from: `        GlobalScope.launch(Dispatchers.Main.immediate) {
            val set = createPopAnimator(disappearing, onAnimationEnd)`,
      to: `        GlobalScope.launch(Dispatchers.Main.immediate) {
            // ${MARKER}
            // 协程恢复时控制器可能已被销毁（快速连续返回等），此时 getView() 会抛
            // RuntimeException("Tried to create view after it has already been destroyed")。
            // 已销毁 = 动画无意义：直接按「动画立即结束」收尾，不再访问视图。
            if (appearing.isDestroyed || disappearing.isDestroyed) {
                onAnimationEnd.run()
                return@launch
            }
            val set = createPopAnimator(disappearing, onAnimationEnd)`,
    },
    // 2b. popWithElementTransitions：create() 是挂起点，恢复后补一次销毁检查。
    //     需要把 onAnimationEnd 传进来才能正常收尾（签名与调用点一起补）。
    {
      from: `    private suspend fun popWithElementTransitions(appearing: ViewController<*>, disappearing: ViewController<*>, resolvedOptions: Options, set: AnimatorSet) {
        val pop = resolvedOptions.animations.pop
        val fade = if (pop.content.exit.isFadeAnimation()) pop else FadeAnimation
        val transitionAnimators = transitionAnimatorCreator.create(pop, fade.content.exit, disappearing, appearing)
        set.playTogether(fade.content.exit.getAnimation(disappearing.view), transitionAnimators)`,
      to: `    private suspend fun popWithElementTransitions(appearing: ViewController<*>, disappearing: ViewController<*>, resolvedOptions: Options, set: AnimatorSet, onAnimationEnd: Runnable) {
        val pop = resolvedOptions.animations.pop
        val fade = if (pop.content.exit.isFadeAnimation()) pop else FadeAnimation
        val transitionAnimators = transitionAnimatorCreator.create(pop, fade.content.exit, disappearing, appearing)
        // ${MARKER}
        // create() 内部挂起期间控制器可能已被销毁，恢复后取 disappearing.view 会抛，先补一次检查。
        if (appearing.isDestroyed || disappearing.isDestroyed) {
            runningPopAnimations.remove(disappearing)
            onAnimationEnd.run()
            return
        }
        set.playTogether(fade.content.exit.getAnimation(disappearing.view), transitionAnimators)`,
    },
    {
      from: `            if (disappearingOptions.animations.pop.sharedElements.hasValue()) {
                popWithElementTransitions(appearing, disappearing, disappearingOptions, set)`,
      to: `            if (disappearingOptions.animations.pop.sharedElements.hasValue()) {
                popWithElementTransitions(appearing, disappearing, disappearingOptions, set, onAnimationEnd)`,
    },
    // 2c. pushWithElementTransition：协程入口 + awaitRender 恢复后各补一次销毁检查。
    //     同样把 onAnimationEnd 传进来（签名与调用点一起补）。
    {
      from: `    ) = GlobalScope.launch(Dispatchers.Main.immediate) {
        appearing.setWaitForRender(Bool(true))
        appearing.view.alpha = 0f
        appearing.awaitRender()
        val fade = if (options.animations.push.content.enter.isFadeAnimation()) options.animations.push.content.enter else FadeAnimation.content.enter
        val transitionAnimators = transitionAnimatorCreator.create(options.animations.push, fade, disappearing, appearing)
        set.playTogether(fade.getAnimation(appearing.view), transitionAnimators)`,
      to: `    ) = GlobalScope.launch(Dispatchers.Main.immediate) {
        // ${MARKER}
        // awaitRender / create 挂起期间控制器可能已被销毁，恢复后取 view 会抛；入口与恢复点都检查。
        if (appearing.isDestroyed || disappearing.isDestroyed) {
            runningPushAnimations.remove(appearing)
            onAnimationEnd.run()
            return@launch
        }
        appearing.setWaitForRender(Bool(true))
        appearing.view.alpha = 0f
        appearing.awaitRender()
        if (appearing.isDestroyed || disappearing.isDestroyed) {
            runningPushAnimations.remove(appearing)
            onAnimationEnd.run()
            return@launch
        }
        val fade = if (options.animations.push.content.enter.isFadeAnimation()) options.animations.push.content.enter else FadeAnimation.content.enter
        val transitionAnimators = transitionAnimatorCreator.create(options.animations.push, fade, disappearing, appearing)
        if (appearing.isDestroyed || disappearing.isDestroyed) {
            runningPushAnimations.remove(appearing)
            onAnimationEnd.run()
            return@launch
        }
        set.playTogether(fade.getAnimation(appearing.view), transitionAnimators)`,
    },
    {
      from: `        if (resolvedOptions.animations.push.sharedElements.hasValue()) {
            pushWithElementTransition(appearing, disappearing, resolvedOptions, set)`,
      to: `        if (resolvedOptions.animations.push.sharedElements.hasValue()) {
            pushWithElementTransition(appearing, disappearing, resolvedOptions, set, onAnimationEnd)`,
    },
    {
      from: `    private fun pushWithElementTransition(
            appearing: ViewController<*>,
            disappearing: ViewController<*>,
            options: Options,
            set: AnimatorSet
    ) = GlobalScope.launch(Dispatchers.Main.immediate) {`,
      to: `    private fun pushWithElementTransition(
            appearing: ViewController<*>,
            disappearing: ViewController<*>,
            options: Options,
            set: AnimatorSet,
            onAnimationEnd: Runnable
    ) = GlobalScope.launch(Dispatchers.Main.immediate) {`,
    },
  ]
)

// ---------------------------------------------------------------------------
// 3. ModalAnimator.kt —— modal show/dismiss 协程的销毁守卫
// ---------------------------------------------------------------------------
patchFile(
  path.join('viewcontrollers', 'modal', 'ModalAnimator.kt'),
  [
    // 3a. showModalWithElementTransition：入口 + awaitRender/create 恢复后守卫。
    //     需要把 listener 传进来（签名与调用点一起补）。
    {
      from: `        if (animationOptions.hasElementTransitions() && disappearing != null) {
            showModalWithElementTransition(appearing, disappearing, animationOptions, set)`,
      to: `        if (animationOptions.hasElementTransitions() && disappearing != null) {
            showModalWithElementTransition(appearing, disappearing, animationOptions, set, listener)`,
    },
    {
      from: `    private fun showModalWithElementTransition(appearing: ViewController<*>, disappearing: ViewController<*>, animationOptions: TransitionAnimationOptions, set: AnimatorSet) {
        GlobalScope.launch(Dispatchers.Main.immediate) {
            appearing.setWaitForRender(Bool(true))
            appearing.view.alpha = 0f
            appearing.awaitRender()
            val appearingFade = if (animationOptions.enter.isFadeAnimation()) animationOptions.enter else defaultAnimation.content.enter
            val transitionAnimators = transitionAnimatorCreator.create(animationOptions, appearingFade, disappearing, appearing)
            set.playTogether(appearingFade.getAnimation(appearing.view), transitionAnimators)`,
      to: `    private fun showModalWithElementTransition(appearing: ViewController<*>, disappearing: ViewController<*>, animationOptions: TransitionAnimationOptions, set: AnimatorSet, listener: ScreenAnimationListener) {
        GlobalScope.launch(Dispatchers.Main.immediate) {
            // ${MARKER}
            // awaitRender / create 挂起期间控制器可能已被销毁，恢复后取 view 会抛；入口与恢复点都检查。
            if (appearing.isDestroyed || disappearing.isDestroyed) {
                runningAnimators.remove(appearing)
                listener.onEnd()
                return@launch
            }
            appearing.setWaitForRender(Bool(true))
            appearing.view.alpha = 0f
            appearing.awaitRender()
            if (appearing.isDestroyed || disappearing.isDestroyed) {
                runningAnimators.remove(appearing)
                listener.onEnd()
                return@launch
            }
            val appearingFade = if (animationOptions.enter.isFadeAnimation()) animationOptions.enter else defaultAnimation.content.enter
            val transitionAnimators = transitionAnimatorCreator.create(animationOptions, appearingFade, disappearing, appearing)
            if (appearing.isDestroyed || disappearing.isDestroyed) {
                runningAnimators.remove(appearing)
                listener.onEnd()
                return@launch
            }
            set.playTogether(appearingFade.getAnimation(appearing.view), transitionAnimators)`,
    },
    // 3b. showModalWithoutElementTransition 协程入口守卫
    {
      from: `    private fun showModalWithoutElementTransition(appearing: ViewController<*>, disappearing: ViewController<*>?, animationOptions: TransitionAnimationOptions, set: AnimatorSet) {
        GlobalScope.launch(Dispatchers.Main.immediate) {
            val appearingAnimation = if (animationOptions.enter.hasValue()) {`,
      to: `    private fun showModalWithoutElementTransition(appearing: ViewController<*>, disappearing: ViewController<*>?, animationOptions: TransitionAnimationOptions, set: AnimatorSet, listener: ScreenAnimationListener) {
        GlobalScope.launch(Dispatchers.Main.immediate) {
            // ${MARKER}
            // 协程真正执行前控制器可能已被销毁，取 view 会抛，直接按「动画立即结束」收尾。
            if (appearing.isDestroyed || disappearing?.isDestroyed == true) {
                runningAnimators.remove(appearing)
                listener.onEnd()
                return@launch
            }
            val appearingAnimation = if (animationOptions.enter.hasValue()) {`,
    },
    {
      from: `            showModalWithElementTransition(appearing, disappearing, animationOptions, set, listener)
        } else {
            showModalWithoutElementTransition(appearing, disappearing, animationOptions, set)`,
      to: `            showModalWithElementTransition(appearing, disappearing, animationOptions, set, listener)
        } else {
            showModalWithoutElementTransition(appearing, disappearing, animationOptions, set, listener)`,
    },
    // 3c. dismiss 协程入口守卫
    {
      from: `        GlobalScope.launch(Dispatchers.Main.immediate) {
            if (runningAnimators.containsKey(disappearing)) {
                runningAnimators[disappearing]?.cancel()
                listener.onEnd()
            } else {`,
      to: `        GlobalScope.launch(Dispatchers.Main.immediate) {
            // ${MARKER}
            // 协程真正执行前控制器可能已被销毁，取 view 会抛，直接按「动画立即结束」收尾。
            if (disappearing.isDestroyed || appearing?.isDestroyed == true) {
                listener.onEnd()
                return@launch
            }
            if (runningAnimators.containsKey(disappearing)) {
                runningAnimators[disappearing]?.cancel()
                listener.onEnd()
            } else {`,
    },
    // 3d. setupDismissAnimationWithSharedElementTransition：create() 恢复后补检查
    //     （签名与调用点一起补 listener）
    {
      from: `                if (animationOptions.hasElementTransitions() && appearing != null) {
                    setupDismissAnimationWithSharedElementTransition(disappearing, appearing, animationOptions, set)`,
      to: `                if (animationOptions.hasElementTransitions() && appearing != null) {
                    setupDismissAnimationWithSharedElementTransition(disappearing, appearing, animationOptions, set, listener)`,
    },
    {
      from: `    private suspend fun setupDismissAnimationWithSharedElementTransition(
            disappearing: ViewController<*>,
            appearing: ViewController<*>,
            animationOptions: TransitionAnimationOptions,
            set: AnimatorSet
    ) {
        val disappearFade = if (animationOptions.exit.isFadeAnimation()) animationOptions.exit else defaultAnimation.content.exit
        val transitionAnimators = transitionAnimatorCreator.create(animationOptions, disappearFade, disappearing, appearing)
        set.playTogether(disappearFade.getAnimation(disappearing.view), transitionAnimators)`,
      to: `    private suspend fun setupDismissAnimationWithSharedElementTransition(
            disappearing: ViewController<*>,
            appearing: ViewController<*>,
            animationOptions: TransitionAnimationOptions,
            set: AnimatorSet,
            listener: ScreenAnimationListener
    ) {
        val disappearFade = if (animationOptions.exit.isFadeAnimation()) animationOptions.exit else defaultAnimation.content.exit
        val transitionAnimators = transitionAnimatorCreator.create(animationOptions, disappearFade, disappearing, appearing)
        // ${MARKER}
        // create() 内部挂起期间控制器可能已被销毁，恢复后取 disappearing.view 会抛，先补一次检查。
        if (disappearing.isDestroyed || appearing.isDestroyed) {
            runningAnimators.remove(disappearing)
            listener.onEnd()
            return
        }
        set.playTogether(disappearFade.getAnimation(disappearing.view), transitionAnimators)`,
    },
  ]
)

console.log('[rnn-transition-crash-patch] 全部补丁处理完毕。')
