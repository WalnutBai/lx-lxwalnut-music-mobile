const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const RNTP = path.join(ROOT, 'node_modules', 'react-native-track-player')

if (!fs.existsSync(RNTP)) {
  console.log('[rntp-foreground-patch] react-native-track-player not installed yet, skip.')
  process.exit(0)
}

const JAVA = path.join(
  RNTP,
  'android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java'
)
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
  src = src.replace(
    /\n\s*\/\/ 播放态通知设为 ongoing[^\n]*\n\s*builder\.setOngoing\(playing\);\n/,
    '\n'
  )
  if (src.includes('builder.setOngoing(') && !src.includes(MARKER)) {
    console.log(
      '[rntp-foreground-patch] WARN: 旧注入未完全清除，中止 java 補丁以免重复，请检查 MetadataManager.java。'
    )
    return
  }
  const anchor = '    public void updatePlayback(boolean playing) {\n'
  if (!src.includes(anchor)) {
    console.log('[rntp-foreground-patch] java anchor not found, skip java.')
    return
  }
  const inject =
    anchor +
    '        builder.setOngoing(playing); ' +
    MARKER +
    ' 播放态通知常驻，防止 ROM（如 OPPO ColorOS/旧华为）误杀前台媒体服务\n'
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
  const anchor =
    '<service android:name=".service.MusicService" android:enabled="true" android:exported="true">'
  if (!src.includes(anchor)) {
    console.log('[rntp-foreground-patch] manifest anchor not found, skip manifest.')
    return
  }
  const inject =
    '<service android:name=".service.MusicService" android:enabled="true" android:exported="true" android:foregroundServiceType="mediaPlayback">'
  src = src.replace(anchor, inject)
  fs.writeFileSync(MANIFEST, src)
  console.log(
    '[rntp-foreground-patch] manifest patched: foregroundServiceType="mediaPlayback" added.'
  )
}

patchJava()
patchManifest()
console.log('[rntp-foreground-patch] done.')
