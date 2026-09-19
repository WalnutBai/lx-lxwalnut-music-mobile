// 固化 RNTP 前台媒体服务保活补丁，解决 OPPO/ColorOS 等 ROM 在播放途中杀掉前台服务导致的「闪退」。
// 根因（已读 RNTP 2.1.2 源码确认）：
//   - MetadataManager.updateNotification() 仅当 session.isActive() 才 startForeground，否则 stopForeground(true)；
//     通知非 ongoing 时，ROM 清理/回收通知会连带杀掉前台服务进程（前台后台都会死，与省电开关无关）。
//   - MusicService 未声明 android:foregroundServiceType="mediaPlayback"，系统/ROM 不将其识别为受保护的媒体播放前台服务。
// 修复：
//   1) 播放态通知 setOngoing(true)：通知常驻，ROM 不清常驻通知的服务。
//   2) MusicService 声明 foregroundServiceType="mediaPlayback"：系统识别为媒体播放前台服务，豁免后台清理/速冻。
// 注意（已修正）：setOngoing 必须无条件执行，不能放在 updatePlayback 内「华为特殊分支」里——
//   本项目 minSdk=21，API 21/22 的华为机型会跳过该分支，导致 ongoing 不生效、老路复发。已挪到方法顶部无条件调用。
// 采用增量插入（非整文件覆盖），避免覆盖其它 apply-*.js 可能已写入的改动；幂等可重复执行，并兼容旧注入迁移。
// 注意：本项目 targetSdk=29，无需补 FOREGROUND_SERVICE_MEDIA_PLAYBACK 权限（Android 14 权限强制仅针对 targetSdk>=34）。
// 在 package.json 的 postinstall 中调用，确保每次 npm install 后原生改动仍在。

const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const RNTP = path.join(ROOT, 'node_modules', 'react-native-track-player')

if (!fs.existsSync(RNTP)) {
  console.log('[rntp-foreground-patch] react-native-track-player not installed yet, skip.')
  process.exit(0)
}

const JAVA = path.join(RNTP, 'android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java')
const MANIFEST = path.join(RNTP, 'android/src/main/AndroidManifest.xml')

const MARKER = '// [rntp-fg-patch] setOngoing'

function patchJava() {
  if (!fs.existsSync(JAVA)) {
    console.log('[rntp-foreground-patch] MetadataManager.java missing, skip java.')
    return
  }
  let src = fs.readFileSync(JAVA, 'utf8')
  if (src.includes(MARKER)) {
    console.log('[rntp-foreground-patch] java already patched, skip.')
    return
  }
  // 兼容迁移：移除旧版插入在 huawei 分支内的注入（若有），避免重复
  src = src.replace(/\n\s*\/\/ 播放态通知设为 ongoing[^\n]*\n\s*builder\.setOngoing\(playing\);\n/, '\n')
  if (src.includes('builder.setOngoing(') && !src.includes(MARKER)) {
    console.log('[rntp-foreground-patch] WARN: 旧注入未完全清除，中止 java 補丁以免重复，请检查 MetadataManager.java。')
    return
  }
  // 无条件注入到 updatePlayback(boolean playing) 方法顶部
  const anchor = '    public void updatePlayback(boolean playing) {\n'
  if (!src.includes(anchor)) {
    console.log('[rntp-foreground-patch] java anchor not found, skip java.')
    return
  }
  const inject = anchor + '        builder.setOngoing(playing); ' + MARKER + ' 播放态通知常驻，防止 ROM（如 OPPO ColorOS/旧华为）误杀前台媒体服务\n'
  src = src.replace(anchor, inject)
  fs.writeFileSync(JAVA, src)
  console.log('[rntp-foreground-patch] java patched: setOngoing(playing) added (unconditional).')
}

function patchManifest() {
  if (!fs.existsSync(MANIFEST)) {
    console.log('[rntp-foreground-patch] AndroidManifest.xml missing, skip manifest.')
    return
  }
  let src = fs.readFileSync(MANIFEST, 'utf8')
  if (src.includes('foregroundServiceType="mediaPlayback"')) {
    console.log('[rntp-foreground-patch] manifest already patched, skip.')
    return
  }
  const anchor = '<service android:name=".service.MusicService" android:enabled="true" android:exported="true">'
  if (!src.includes(anchor)) {
    console.log('[rntp-foreground-patch] manifest anchor not found, skip manifest.')
    return
  }
  const inject = '<service android:name=".service.MusicService" android:enabled="true" android:exported="true" android:foregroundServiceType="mediaPlayback">'
  src = src.replace(anchor, inject)
  fs.writeFileSync(MANIFEST, src)
  console.log('[rntp-foreground-patch] manifest patched: foregroundServiceType="mediaPlayback" added.')
}

patchJava()
patchManifest()
console.log('[rntp-foreground-patch] done.')
