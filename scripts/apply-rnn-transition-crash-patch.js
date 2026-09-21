// 修复 RNN 共享元素/元素转场在「控制器已销毁」时的崩溃。
//
// 崩溃形态（用户实机）：
//   java.lang.RuntimeException: Tried to create view after it has already been destroyed
//     at ViewController.getView(ViewController.java:214)
//     at ChildController.getView(ChildController.java:44)
//     at ExistingViewFinder.find(ExistingViewFinder.kt:18)
//     at TransitionSetCreator$createSharedElementTransitions$2$1.invokeSuspend
//     at ViewControllerKt.waitRender$2$1.run(ViewControllerKt:11)
//
// 机制（读 RNN 7.39.2 源码逐行核对）：
//   StackAnimator.pushWithElementTransition() 里先 `appearing.awaitRender()` 等目标页渲染完，
//   之后才由 TransitionSetCreator 去 from/to 两个控制器上按 nativeID 找视图；
//   ExistingViewFinder.find() 第一行就是 `ReactFindViewUtil.findView(root.view, nativeId)`，
//   而 ViewController.getView() 在 `view == null && isDestroyed` 时**直接抛 RuntimeException**。
//   即：等待渲染的这段时间里，参与转场的某个控制器被销毁了（快速返回、连续导航、
//   弹层被销毁等），协程恢复后照旧去取它的视图 → 抛异常 → 原生崩溃（JS 无法捕获）。
//
// 修法：把「控制器已销毁」视同「找不到该视图」，返回 null。
//   这一步是安全的降级 —— TransitionSetCreator 本来就会 .filter { it.isValid() }，
//   而 SharedElementTransition.isValid() / ElementTransition.isValid() 正是「from、to / view
//   是否被赋值过」；查不到就判为无效，转场集合里少这一个元素动画，页面照常 push/pop，不崩。
//
// ⚠️ 本补丁改的是 node_modules 里 RNN 的 Kotlin 源码（RNN 由源码参与编译），
//    必须重新打包才在真机生效；由 package.json 的 postinstall 自动应用，重装依赖后不会丢。
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(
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
  'reactnativenavigation',
  'views',
  'element',
  'finder',
  'ExistingViewFinder.kt'
)

if (!fs.existsSync(TARGET)) {
  console.log('[rnn-transition-crash-patch] react-native-navigation 未安装，跳过。')
  process.exit(0)
}

const source = fs.readFileSync(TARGET, 'utf8')

const from = `    override suspend fun find(root: ViewController<*>, nativeId: String) = suspendCoroutine<View?> { cont ->
        when (val view = ReactFindViewUtil.findView(root.view, nativeId)) {`

const to = `    override suspend fun find(root: ViewController<*>, nativeId: String) = suspendCoroutine<View?> { cont ->
        // [lx-x patch: apply-rnn-transition-crash-patch.js]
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
        when (val view = ReactFindViewUtil.findView(rootView, nativeId)) {`

if (source.includes('[lx-x patch: apply-rnn-transition-crash-patch.js]')) {
  console.log('[rnn-transition-crash-patch] 已应用，跳过。')
  process.exit(0)
}
if (!source.includes(from)) {
  console.warn('[rnn-transition-crash-patch] 未找到预期片段，跳过（RNN 版本可能已变更）。')
  process.exit(0)
}

fs.writeFileSync(TARGET, source.replace(from, to), 'utf8')
console.log('[rnn-transition-crash-patch] 已让转场视图查找容忍「控制器已销毁」。')
