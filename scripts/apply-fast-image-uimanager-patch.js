//
//   E  Unhandled SoftException
//      com.facebook.react.bridge.ReactNoCrashSoftException:
//      Cannot get UIManager because the context doesn't contain an active CatalystInstance.
//        at UIManagerHelper.getUIManager(UIManagerHelper.java:77)
//        at UIManagerHelper.getEventDispatcherForReactTag(UIManagerHelper.java:106)
//        at FastImageViewWithUrl.onAfterUpdate(FastImageViewWithUrl.java:156)
//




//


//
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const TARGET = path.join(
  ROOT,
  'node_modules',
  '@d11',
  'react-native-fast-image',
  'android',
  'src',
  'main',
  'java',
  'com',
  'dylanvann',
  'fastimage',
  'FastImageViewWithUrl.java'
)
const MARKER = '[lx-x patch: apply-fast-image-uimanager-patch.js]'

if (!fs.existsSync(TARGET)) {
  console.log('[fast-image-uimanager-patch] @d11/react-native-fast-image not installed, skipped.')
  process.exit(0)
}

const source = fs.readFileSync(TARGET, 'utf8')
if (source.includes(MARKER)) {
  console.log('[fast-image-uimanager-patch] already applied, skipped.')
  process.exit(0)
}

const FROM = `            EventDispatcher dispatcher = UIManagerHelper.getEventDispatcherForReactTag(context, getId());
            int surfaceId = UIManagerHelper.getSurfaceId(this);
            FastImageLoadStartEvent event = new FastImageLoadStartEvent(surfaceId, getId());`

const TO = `            // ${MARKER}
            // root 已 detach / CatalystInstance 已销毁时不要再问 UIManager：
            // 那时 getUIManager 会抛 ReactNoCrashSoftException（不崩，但每次刷一行 E 日志）。
            EventDispatcher dispatcher = null;
            int surfaceId = 0;
            try {
                dispatcher = UIManagerHelper.getEventDispatcherForReactTag(context, getId());
                surfaceId = UIManagerHelper.getSurfaceId(this);
            } catch (Exception ignored) {
                // 拿不到就当作没有 dispatcher —— 下面本来就有 null 判空
            }
            FastImageLoadStartEvent event = new FastImageLoadStartEvent(surfaceId, getId());`

if (!source.includes(FROM)) {
  console.warn(
    '[fast-image-uimanager-patch] 未找到预期片段，跳过（库版本可能已变更）：'
  )
  console.warn(`  ${FROM.split('\n')[0].trim()}`)
  process.exit(0)
}

fs.writeFileSync(TARGET, source.replace(FROM, TO), 'utf8')
console.log('[fast-image-uimanager-patch] FastImageViewWithUrl.java patched.')
