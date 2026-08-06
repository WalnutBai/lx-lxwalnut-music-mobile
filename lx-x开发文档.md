# LX-X 音乐（lx-lxwalnut-music-mobile）开发文档

> 版本：26.08.05.Beta（versionCode 260723）
> 平台：Android only（无 iOS）
> 基座：React Native 0.73 音乐App，三改自 lx-netease-music-mobile
> 本文基于 `lx-x/` 工程 + `graphify-out/` 依赖图谱 + 实际源码核对整理

---

# 一、技术栈 / 结构 / 构建环境

## 1.1 技术栈

| 维度 | 技术选型 |
|---|---|
| 开发框架 | React Native **0.73.11**（新架构 `newArchEnabled=false` 关闭） |
| UI 框架 | React **18.2.0**，TypeScript **5.7.3** |
| 路由 / 导航 | **react-native-navigation**（wix）**v7.39.2**（非 react-navigation） |
| 状态管理 | MobX 风格 store，集中在 `src/store/`（按领域分子目录） |
| 播放内核 | **react-native-track-player**（lyswhut fork `d4a062f7`）+ 自写 EQ 补丁（`scripts/rntp-eq`） |
| 动画 | react-native-reanimated **3.15.5**、react-native-svg |
| 图标 / 字体 | react-native-vector-icons、自生成字体（generate-font.js / opentype / svg2ttf） |
| 本地存储 | @react-native-async-storage/async-storage、react-native-fs、react-native-file-system（lyswhut fork） |
| 媒体元数据 | react-native-local-media-metadata（lyswhut fork）、react-native-video |
| 后台定时 | react-native-background-timer（lyswhut fork） |
| 网络 | axios、@react-native-cookies/cookies、react-native-udp、react-native-webview |
| 加密 / 签名 | crypto-js、node-forge、@craftzdog/react-native-buffer、react-native-quick-base64、react-native-quick-md5、pako、iconv-lite、he |
| 同步 | webdav **5.8.0**、jszip、onedrive |
| 歌词 | lrc-file-parser、react-native-local-media-metadata |
| 崩溃捕获 | react-native-exception-handler |
| 主题编辑 | react-native-color-picker |
| 跨模块通信 | message2call |

## 1.2 目录结构

```
lx-x/
├─ index.js                 # 入口：→ shim.js（注入 global.Buffer）→ src/app.ts
├─ src/
│  ├─ app.ts                # 应用初始化、console 日志打标、导航/核心装配
│  ├─ config/               # setting.ts（mergeSetting+DEEP_KEYS）、defaultSetting.ts、constant.ts
│  ├─ core/                 # 核心逻辑层
│  │  ├─ player/            # player.ts、playerErrorHandler.ts、timeoutExit.ts
│  │  ├─ init/player/       # playerEvent.ts(handleError)、lyric.ts、playProgress.ts、player.ts
│  │  ├─ music/             # index.ts、online.ts、local.ts、urlValidator.ts、utils.ts（换源/换平台底层）
│  │  ├─ sync/ webdavMusic/ oneDrive/   # 数据同步
│  │  ├─ xiaomusic/ xiaoaiService.ts    # 小爱协同 / 语音控制
│  │  ├─ musicRecognition.ts desktopLyric.ts networkLyric.ts visualizer/
│  │  ├─ announcement.ts version.ts theme.ts download.ts list.ts songlist.ts
│  │  └─ lyric.ts search.ts userApi.ts cache.ts common.ts dislikeList.ts hotSearch.ts leaderboard.ts
│  ├─ store/                # MobX 状态（player/list/search/setting/sync/theme/user/userApi/version/...）
│  ├─ navigation/           # registerScreens.tsx 注册所有页面
│  ├─ screens/              # Home / PlayDetail / SonglistDetail / AlbumDetail / ArtistDetail
│  │                       # Comment / SimilarSongs / DownloadManager / DebugPanel / ThemeEditor
│  ├─ plugins/              # player、lyric、storage、sync 插件（含可扩展音源 SDK）
│  ├─ components/           # 通用 UI（Icon、Text、StatusBar、Toast、Drawer 等）
│  ├─ theme/                # themes/createThemes.js（构建主题）、主题运行态
│  ├─ event/                # appEvent.ts（error / playerError 等全局事件总线）
│  ├─ lang/                 # zh-cn.json、zh-tw.json（i18n-ally）
│  ├─ types/                # ~20 个 .d.ts（setting/music/sync/player/theme 等）
│  └─ utils/
│     ├─ musicSdk/          # 可插拔音源适配器：wy / tx / kg / kw / mg / bilibili
│     ├─ log.ts debugLog.ts playerLog.ts searchLog.ts txLog.ts bootLog.ts preloadLog.ts
│     ├─ audioFx.ts equalizer.ts     # 音效 / 均衡器 JS 桥
│     ├─ fs.ts data.ts tools.ts common.ts
│     └─ ...
├─ android/                 # 原生工程（Java）
│  └─ app/src/main/java/com/lxwalnut/music/mobile/
│     ├─ audiofx/           # AudioFxModule.java + AudioFxPackage.java（音效桥）
│     ├─ crypto/ lyric/ userapi/ musicrecognition/ utils/ widget/ cache/ proxy/   # 原生桥模块
│     ├─ MainActivity / MainApplication / LxmHeadlessServer
├─ scripts/
│  ├─ rntp-eq/              # 修改后的 RNTP 源码（含 EqualizerModule.java），postinstall 注入 node_modules
│  └─ apply-rntp-eq-patch.js
├─ graphify-out/            # 依赖图谱分析产物（GRAPH_REPORT.md / graph.html / graph.json）
├─ publish/                 # 公告、changelog、发布资源
├─ debug_tool.py debugger.html   # 电脑端调试面板（WebSocket 日志代理）
├─ patchMediaLayout.js      # postinstall：patch RNTP 通知栏元数据
├─ metro.config.js babel.config.js tsconfig.json
└─ package.json
```

### 关键原生桥模块（Java ? JS）

| 模块 | 职责 |
|---|---|
| `EqualizerModule` | 图形均衡器（在 RNTP fork 内 `scripts/rntp-eq/.../EqualizerModule.java`），基于系统 `android.media.audiofx.Equalizer` |
| `AudioFxModule` / `AudioFxPackage` | 音效：低音/高音/立体声宽度/等响度/混响/空间音频 |
| `CryptoModule` | 原生 RSA/AES，用于用户 API 与签名 |
| `LyricModule` | 桌面歌词原生视图、逐字歌词渲染 |
| `UserApiModule` | 用户自定义 API 源加载与执行 |
| `MusicRecognitionModule` | 听歌识曲（录音→识别） |
| `UtilsModule` | 电池优化、工具事件 |
| `WidgetModule` / `MusicWidgetProvider` | 桌面 4×1 / 4×2 小部件 |
| `CacheModule` | 缓存清理 |
| `ProxyModule` | 代理服务器（部分音源解锁） |
| `LxmHeadlessServer` | 无界面后台服务（保活 / 小爱控制） |

## 1.3 构建环境

| 项 | 版本 / 要求 |
|---|---|
| Node | **v18**（`.nvmrc`），npm ≥ 8.5.2 |
| Java | **21**（temurin-21，CI 用 Microsoft dist） |
| Android SDK | compile/target **35**，min **21** |
| NDK | **26.1.10909125** |
| Kotlin | **1.9.24** |
| Gradle | `org.gradle.jvmargs=-Xmx4096m` |
| 包管理 | **npm**（`package-lock.json` 为锁文件；`npm ci` 复现构建） |

### 构建 / 调试命令

```
npm run dev              # 安卓开发运行（--active-arch-only）
npm run dev:no-flipper   # 同上但跳过 Flipper（NO_FLIPPER=1）
npm run start            # 启动 Metro（实验性 debugger）
npm run sc               # Metro + 清缓存
npm run rd               # React DevTools
npm run menu             # ADB 打开 RN 调试菜单
npm run bundle-android   # 打包 JS + 资源进 android/
npm run pack:android     # 构建 Release APK（cd android && gradlew assembleRelease）
npm run clear            # 清理安卓构建
npm run clear:full       # git clean（保留 keystore）
npm run build:theme      # 由 src/theme/themes 重新生成主题文件
npm run publish <ver>    # 更新 changelog 版本
```

### 构建注意点（踩坑）

- **Metro 补丁**：`patchMediaLayout.js`（postinstall 执行）修改 RNTP Java，交换通知栏 REWIND/SKIP_TO_PREVIOUS 顺序、移除通知时间戳；改动 RNTP 依赖后需重跑或手动应用。
- **rntp-eq 补丁**：`apply-rntp-eq-patch.js`（postinstall）把 `scripts/rntp-eq` 的 3 个源文件复制进 `node_modules/react-native-track-player`（因是 git 引用，patch-package 无法生成补丁）。
- **`react-native-buffer`** 在 `metro.config.js` 显式 alias，不可删。
- **生产构建** 用 `babel-plugin-transform-remove-console` 剥离 `console.*`（仅保留 error/warn）。开发期 `src/app.ts` 给 console 打 `###RN_DEBUG_START###/###RN_DEBUG_END###` 标记供电脑调试面板抓取。
- **CI**（`.github/workflows/release.yml`）：push `main` 触发安卓构建 + GitHub Release；密钥经 Secrets；Release 说明取 `publish/changeLog.md` 首段。
- **约束**：仅 Android；无测试框架（`test.js` 是 AES/RSA 实验脚本，非测试套件）；keystore（`Walnut.jks`/`keystore.properties`）不入库。

---

# 二、软件使用参考的项目

| 参考项目 | 路径 | 在本项目中的作用 |
|---|---|---|
| 原项目（上游） | `Yuanma/lx-music-mobile` | LX Music Mobile 原始架构、音乐 SDK 模式、RN 工程结构的基础 |
| 二改项目 | `Yuanma/lx-netease-music-mobile` | 网易云单平台改版，本项目（三改）的直接基座 |
| 本项目（三改） | `lx-x/`（基于 lx-netease-music-mobile） | 在二改基础上扩展多音源（QQ/酷狗/酷我/哔哩/咪咕）、歌手&专辑搜索、多平台登录、听歌识曲、小爱协同等 |
| Web 播放器参考 | `API/sonic-topography` | 应用内 WebView 网页播放器 / 可视化（其构建产物 `sonic-topography/assets` 已打包进 `android/app/src/main/assets`） |
| 网易 API 源码参考 | `Yuanma/lx-netease-music-mobile` | 网易云接口、加密/签名（crypto）实现参考 |
| QQ 源码参考 | `API/QQMusicApi-new` | QQ 音乐接口实现参考 |
| 酷狗 API 参考 | `API/KuGouMusicApi` | 酷狗接口实现参考（含 `infSign` 签名，见 `src/utils/musicSdk/kg/vendors/infSign.min.js`） |
| 主题设计参考 | `desktop/lx-Miao-moe-music-desktop-master` | 主题视觉 / 配色 / 布局设计参考 |
| 均衡器 & 音效参考 | `Halcyon` | 软件 DSP 均衡器（Media3 `AudioProcessor` + 自写 BiQuad 参量均衡器，固定 10 段）参考；本项目当前走系统 EQ，详见第六章 |
| 小爱协同参考 | `API/xiaomusic` | 小爱音箱 / 小爱协同（歌单推送、语音控制）接口参考 |
| 第三方歌词获取 | `Yuanma/LyricProvider/lx-music` | 适配歌词（逐字/翻译/罗马音）第三方歌词源参考 |

> 已核实上述 9 个参考目录均存在于工程仓库中。

---

# 三、日志输出方式

软件共有 **5 类日志出口**，按「使用者 / 落点 / 写法」区分：

### 3.1 Debug RN（React Native 原生调试）
- 开发期 `console.log/warn/error` 经 `src/app.ts` 包装，自动包裹 `###RN_DEBUG_START### ... ###RN_DEBUG_END###` 标记。
- 配合 **Flipper / React DevTools**（`npm run rd`）查看；生产包经 `transform-remove-console` 仅保留 error/warn。

### 3.2 电脑面板输出（debug_tool.py + debugger.html）
- `debug_tool.py`：Python 脚本，启动 Metro，通过 **WebSocket** 代理结构化日志，并起一个本地 Web 服务托管 `debugger.html`。
- `debugger.html`：自研 Web 调试 UI，实时展示带标记的 console 输出（需启动时传入工程绝对路径）。
- 这是「在电脑浏览器里看手机日志」的主通道。

### 3.3 软件设置内（App 内 DebugPanel + 设置开关）
- **DebugPanel 页**（`src/screens/DebugPanel/index.tsx`）：日志过滤开关，由 `src/utils/debugLog.ts` 实现（`shouldBlock` + `TAG_PATTERNS`，持久化于 AsyncStorage `debug_panel_log_filters`）。可调类别：
  - `announcement` → 控制 `[Announcement]` 日志
  - `source_test` → 控制 `[源测试]`、`[LX Music SDK]`
  - `player_quality` → 控制 `[播放策略]`、`[音质验证]`、`[音质选择]`、`[用户选择音质]`
  - `plugin_logs` → 控制 `[在线播放]`、`[在线匹配源]`（默认关）
  - 另含「缓存探活调试」「自定义版本号 / 公告 ID 注入」等调试开关。
- **设置项开关日志**：
  - `playerLog`（`common.isEnablePlayerLog`）→ 输出 `[Player]` 标签日志
  - `searchLog`（`common.isEnableSearchLog`）→ 输出 `[Search]` 标签日志
  - 总开关 `global.lx.isEnableLog` 门控上述两者

### 3.4 落盘文件（持久化 / 可导出）
- `src/utils/log.ts`：统一日志封装 `log.info/warn/error`，写入 `temporaryDirectoryPath/error.log`（超过 5MB 自动截断），同时回显 console。提供 `getLogs()/clearLogs()`。
- `source_test.log`：`sourceTestLog` 专用，记录音源测试日志（同时 `console.log('[源测试] ...')`）。
- `bootLog`（`src/utils/bootLog.ts`）：内存态开机日志，`getBootLog()` 可取。

### 3.5 其他输出方式
- **toast**：UI 层即时反馈（图谱核心节点 `toast()`）。
- **崩溃日志**：`react-native-exception-handler` 捕获未处理异常。
- **状态栏文案**：播放错误/状态通过 `playStatus.setStatusText` 显示。
- **原生 Logcat**：Android 侧 `Log.d/Log.e`（如 `AudioFxModule`、`EqualizerModule`）经 `adb logcat` 查看。

### 3.6 日志写法速查

```ts
// 1) 通用落盘日志（推荐）
import { log } from '@/utils/log'
log.info('xxx')        // → error.log + console
log.warn('xxx')
log.error(err)

// 2) 受设置开关控制的专题日志
import playerLog from '@/utils/playerLog'
playerLog.info('[Player] 播放开始')   // 需 common.isEnablePlayerLog + global.lx.isEnableLog

// 3) 带标签的 console（DebugPanel 可过滤）
console.log('[Announcement] ...')
console.log('[源测试] ...')
console.log('[播放策略] ...')

// 4) DebugPanel 过滤开关
import { setLogFilter, getLogFilter } from '@/utils/debugLog'
setLogFilter('player_quality', false)   // 关闭该类日志在控制台的打印
```

---

# 四、软件的所有功能

## 在线与本地播放
- **在线听歌**：多音源（网易云 wy / QQ tx / 酷狗 kg / 酷我 kw / 咪咕 mg / 哔哩 bilibili）在线播放，自动选源与失败恢复。
- **本地听歌**：扫描本地音乐、WebDAV 挂载目录播放。
- **WebDAV 播放**：直接流式播放 WebDAV 上的音乐文件（不下载）。
- **歌曲下载**：支持选中音质下载到本地（下载管理器 `DownloadManager`）。

## 歌词
- **逐字歌词**：逐字（卡拉OK式）滚动歌词，支持翻译、罗马音；桌面歌词（`desktopLyric`）、悬浮歌词。
- **本地音乐文件编辑**：编辑本地歌曲元数据（标题/歌手/专辑/封面/内嵌歌词），见 `MetadataEdit`。
- **第三方歌词获取**：适配 `LyricProvider` 的逐字/翻译/罗马音歌词源。

## 识别与发现
- **听歌识曲**：录音→识别当前播放歌曲（`MusicRecognitionModule`）。
- **每日推荐**：基于 cookie 的各平台每日推荐 / 新歌（`dailyRec`）。
- **搜索**：歌曲 / 歌手 / 专辑 / 歌单 / 排行榜 / 热门搜索。

## 数据同步
- **WebDAV 数据同步**：歌单、播放历史、设置等经 WebDAV 双向同步（`webdavSync.ts`）。
- **OneDrive 同步**：账号授权后云同步。
- **QQ / 网易 / 酷狗 数据在线同步**：登录后同步收藏歌单、红心歌曲等。
- **小爱协同**：歌单推送到小爱音箱、语音控制（播放/上下曲/歌单/歌手）。

## 界面
- **播放界面新旧两套 UI**：`PlayDetail` 提供经典与新版两套播放页。
- **列表界面新旧两套 UI**：列表页（`NewListUI` / 旧版）可切换。
- **新 UI 跳转能力**：点击跳转歌手、专辑、相似歌手（`SimilarSongs`）。
- **状态栏长按定位歌曲**：通知/状态栏长按可定位当前播放歌曲。
- **主题编辑**：`ThemeEditor` 自定义主题、配色、背景图导出。

## 音源质量
- **音源测试**：测试第三方音源的最高支持音质与实际可用状态（`SourceTest`）。
- **音源实际音质测试逻辑**：探测各音源 `qualityList`、搜索/播放接口可用性、限流识别，校验实际返回音质与请求是否一致（见第五章 `matchQualityBySize`）。

## Web 与扩展
- **Web 播放器**：内嵌基于 `sonic-topography` 的网页播放器 / 可视化。
- **桌面小部件**：4×1 / 4×2 原生 RemoteViews 小部件（进度、按钮、封面）。
- **定时关闭**：`timeoutExit`（播完当前曲停 / 立即退出）。
- **均衡器与音效**：图形均衡器 + 低音/高音/立体声/等响度/混响（见第六章）。

---

# 五、软件播放错误时错误处理逻辑

播放错误采用**两级防线**：① 事前 `validateAudioUrl` 拦截坏链/加密格式；② 事后 `executeFailureStrategy` 恢复。

## 5.1 触发入口
| 入口 | 位置 | 说明 |
|---|---|---|
| A. 原生播放错误 | `src/plugins/player/service.ts:90`（`PlaybackError`） | 清 `@music_url__<id>*` 缓存 → `app_event.error()`（暂停 UI/歌词/进度）+ `app_event.playerError()`（恢复主控） |
| B. 取 URL 失败 | `src/core/player/player.ts:168/200/231` | URL 为空 / 校验不通过 / 异常，三处调 `executeFailureStrategy` |
| C. 加载卡死 | `src/core/init/player/playerEvent.ts:22`（25s）/ `player.ts:74`（30s） | 25s 走恢复链，30s 硬跳下一首 |
| D. 状态震荡 | `service.ts:129` | Buffering?Playing 500ms 内 ≥3 次，四阶段自愈（pause/seek/重载） |

## 5.2 恢复主控 `handleError`（`playerEvent.ts:59`）
- **① 快速重试**：门控 `player.enableFailureStrategy`（默认 **false**，故开箱跳过重试），`retryNum<2` 时重取 URL（文案「3 次」实际 2 次）。
- **② 策略链**：`strategyRetryCount<3` 时调用 `executeFailureStrategy`，用闭包变量 `triedUrls`（跨轮去重）+ `strategyStartIndex`（续跑，不重头）避免死循环。
- **③ 兜底**：全部失败 → `playerError=true` → 停止，状态栏「播放失败」。

## 5.3 失败策略 `failureStrategy`
定义于 `src/core/player/playerErrorHandler.ts:16`，可在设置页拖拽排序（不可增删）：

| key | 中文 | 行为 |
|---|---|---|
| `lowerQuality` | 降音质 | 按 `QUALITY_RANK` 逐级降（master→atmos→hires→flac→320k→192k→128k） |
| `togglePlatform` | 换平台 | `getOtherSource` 全网搜同名歌逐平台试（12s 超时） |
| `toggleSource` | 自动换音源 | 遍历用户自定义 API 插件（每插件 8s 超时） |
| `playNext` | 下一首 | 放弃当前曲 |

默认配置 `['lowerQuality','togglePlatform','playNext','toggleSource']`，且 `playNext` 排在 `toggleSource` 前、`enableAutoToggleSource` 默认 false —— **默认实际走到 playNext 即跳下一首**。相关默认见 `src/config/defaultSetting.ts:154-157`，`player.failureStrategy` 已登记进 `src/config/setting.ts` 的 `DEEP_KEYS` 做深合并。

## 5.4 策略引擎内部（`executeFailureStrategy`）
1. **Bilibili 特判**：直接跳下一首。
2. **同源重取（硬编码前置，不可配）**：清缓存→重取→`validateAudioUrl(5s)`。
3. **断网探测**：HEAD `gstatic generate_204`（3s abort）；完全断网则走**本地优先分支** `findLocalDownloadedFile`（下载任务匹配 / 命名模板 / 目录模糊匹配），命中后读内嵌歌词+封面续播。
4. **遍历用户策略链**：每个候选 URL 都过 `validateAudioUrl`，通过才采用。

## 5.5 特殊错误分类（`src/core/music/urlValidator.ts`）
- **加密格式** `ENCRYPTED_EXTENSIONS`：mflac/mgg/ncm/kgm/kgg/vpr/kwm 等 DRM 容器 → 直接判不可播放，播放器永不拿到加密文件。
- **可播放格式** `PLAYABLE_EXTENSIONS`：mp3/flac/ogg/aac/m4a/wav/opus 等；扩展名为空时放行（CDN 常不给线索）。
- **音质匹配** `matchQualityBySize`：用 `content-length` 识破「点 flac 给 320k」，但**音质不符不算错误**，仅把 UI 音质徽标改成真实值继续播。
- **Cookie 失效** `markCookieExpired`（`src/utils/hooks/useCookieGuard.ts`）：仅用于用户/歌单/每日推荐等**元数据接口**（约 20 处），**未接入播放链路**——播放失败不会弹「Cookie 过期」，只表现为普通 URL 失败。这是已知体验缺口。
- **本地音乐**：同一 `handleError`，但 `isOnlineMusic=false` 使三大在线策略 early-return，实际只剩 `playNext`；取 URL 阶段走 `local.ts` 六级降级搜索；`file://`/WebDAV 在验证层短路放行。

## 5.6 关键文件
`playerErrorHandler.ts`、`playerEvent.ts`、`service.ts`、`player.ts`、`urlValidator.ts`、`core/music/utils.ts`、`useCookieGuard.ts`、`core/music/local.ts`。

---

# 六、均衡器 & 音效技术

软件音效分两部分：**图形均衡器（系统 EQ）** + **其他音效（系统 audiofx）**。

## 6.1 图形均衡器（Graphic EQ）
- **实现位置**：修改后的 RNTP fork 内 `scripts/rntp-eq/android/.../module/EqualizerModule.java`（postinstall 注入 node_modules），基于 **`android.media.audiofx.Equalizer`**（系统均衡器）。
- **频段数由设备 ROM 决定**：应用层只能读不能改；用户设备实测仅暴露 **5 段**（60 / 230 / 910 / 3600 / 14000 Hz）。
- **JS 桥** `src/utils/equalizer.ts`：`getNumberOfBands / getCenterFreq / setBandLevel / usePreset / getPresetLevels`（原子应用预设并读回，避免跨桥竞态）、自定义预设持久化（跨设备段数做插值）。
- **会话策略**：播放开始后 `setSessionId(播放器会话)` 挂载；未播放时用**静音 keep-alive `AudioTrack` 占位会话**，使 EQ 始终可创建/调节。前提 `audioOffload=false`（见 `plugins/player/index.ts`）。

## 6.2 其他音效（AudioFxModule）
`android/app/.../audiofx/AudioFxModule.java` + `AudioFxPackage.java`，全部基于 `android.media.audiofx.*` 公开 API，挂到播放器音频会话：

| 音效 | 原生类 | 说明 |
|---|---|---|
| 低音 | `BassBoost` | strength 0~1000 |
| 高音 | `DynamicsProcessing`（postEq 高频搁架 4k~20k） | 带 `limiter` 防增益后削波；构造参数顺序已对照 AOSP 核实（preEq→**mbc 必须关**→postEq→limiter） |
| 立体声宽度 | `Virtualizer` | strength 0~1000 |
| 等响度 | `LoudnessEnhancer` | gain millibel |
| 混响 | `PresetReverb` | 7 个预设（关闭/小房间/中房间/大房间/中大厅/大厅/板式） |
| 空间音频 | `Spatializer`（AudioManager 级） | 仅记录用户意图，实际由系统/耳机决定，应用层不可直接开关 |

- 会话策略与 Equalizer 一致（keep-alive 占位）。
- JS 桥 `src/utils/audioFx.ts`：`applySavedAudioFx()` 在播放开始/恢复时绑定会话并下发已保存配置。

## 6.3 与 Halcyon 的对比（参考项目）
- **lx-x 当前方案 = 系统 EQ**：段数由 ROM 决定（常见 5 段），实现简单、零额外 CPU。
- **Halcyon 方案 = 软件 DSP**：Media3 `AudioProcessor` + 自写 Kotlin `BiQuad` 参量均衡器，**固定 10 段**（31/62/125/…/16000Hz），不依赖系统 EQ，任意设备一致。
- 若需要固定 10 段，需把 Halcyon 的 DSP 移植进 RNTP fork 并切换 JS 到自定义 DSP 接口（较大重写，旧 keepAlive/sessionId/usePreset 体系作废）。目前**按需评估**。

---

# 七、动画效果

## 7.1 设置板块展开/收缩动画

**实现文件**：`src/screens/Home/Views/Setting/components/Section.tsx`

- 使用 `Animated.spring` 驱动展开箭头图标的旋转（`useNativeDriver: true`）
- 参数：`friction: 7, tension: 40`，产生带弹性的弹簧效果
- 旋转角度从 `0deg`（展开）到 `180deg`（收缩），通过 `interpolate` 映射
- 内容展开/收缩通过 React 条件渲染 `{expanded ? <View>{children}</View> : null}` 实现（无高度过渡动画，直接显隐）
- 展开状态持久化在 `common.sectionExpandedStatus` 中（每个 `sectionId` 一个布尔值），通过 `settingAction.updateSetting` 保存

## 7.2 动画层次总结

| 层次 | 位置 | 动画类型 | 说明 |
|---|---|---|---|
| 1 | `Section.tsx` | `Animated.spring`（native driver） | 箭头图标旋转（展开/收缩切换） |
| 2 | `Section.tsx` | 条件渲染 | 内容区域的显隐（无过渡动画） |
| 3 | `CircularProgress.tsx` | `Animated.timing`（线性） | 底部播放器封面进度环（1000ms 平滑跟随 / 200ms 快速跳转） |
| 4 | 全局 | `react-native-reanimated` | 页面切换、列表滑动等由导航层控制 |

> **注意**：`Section` 的内容显隐没有过渡动画，只有箭头旋转有弹簧动画。如需加内容展开动画，可改为 `Animated.timing` 驱动 `maxHeight` 或 `opacity`。

---

# 八、主题设置详解

## 8.1 主题设置板块内容

**文件**：`src/screens/Home/Views/Setting/settings/ThemeScreen.tsx`

主题设置包含以下配置项：

| 设置项 | 设置 Key | 说明 |
|---|---|---|
| 主题选择 | `theme.name` | 切换预设主题 |
| 自动主题 | `theme.isAutoTheme` | 跟随系统深色/浅色模式 |
| 动态背景 | `theme.isDynamicBg` | 背景图随歌曲切换 |
| 侧栏动态背景 | `theme.isSidebarDynamicBg` | 侧边栏使用动态背景 |
| 侧栏跟随主题 | `theme.isSidebarFollowCustomTheme` | 侧栏背景跟随自定义主题而非动态图 |
| 列表动态背景 | `theme.isMylistDynamicBg` | 我的歌单列表使用动态背景 |
| 字体阴影 | `theme.isFontShadow` | 文字是否加阴影 |
| 横屏拉伸 | `theme.isLandscapeStretch` | 横屏时封面是否拉伸填满 |
| 自定义背景图 | `theme.customBgPath` | 本地图片路径 |
| **背景图片不透明度** | `theme.picOpacity` | 0-100，控制背景图层的透明程度 |
| **内容区域不透明度** | `theme.sectionOpacity` | 0-100，控制设置页各 Section 卡片的背景透明度 |
| **底层播放器背景不透明度** | `theme.bottomPlayerBgOpacity` | 0-100，默认 35，控制底部播放栏背景透明程度 |
| **卡片圆角** | `theme.bottomPlayerRadius` | 底部播放器卡片的圆角半径 |
| **子容器不透明度** | `theme.subContainerOpacity` | 各子模块（如均衡器滑块区）的背景透明度 |

## 8.2 不透明度相关设置的实现模式

以上不透明度类设置均遵循相同模式（参考 `PicOpacity.tsx` / `BottomPlayerOpacity.tsx`）：

```ts
// 读取设置值
const picOpacity = useSettingValue('theme.picOpacity')
// 本地临时滑块值（拖动时实时预览，松手才写入）
const [sliderValue, setSliderValue] = useState(picOpacity)
const [isSliding, setSliding] = useState(false)

// 松手时持久化
const handleSlidingComplete = (value) => {
  setSliding(false)
  if (picOpacity === value) return
  updateSetting({ 'theme.picOpacity': value })
}
```

- 滑动过程中显示 `sliderValue`（实时预览），松手后还原为 `picOpacity`（持久化值）
- 所有不透明度值为 0-100 整数，由 JS 层解析为 CSS `rgba(..., opacity/100)` 应用到对应 View 的 `backgroundColor`
- `Section.tsx` 背景透明度即通过 `adjustColorOpacity(theme['c-main-background'], sectionOpacity)` 实现

---

# 九、底部播放圆形进度条

**实现文件**：`src/components/player/PlayerBar/components/CircularProgress.tsx`

## 9.1 功能说明

底部播放栏封面图上的圆形进度环，随歌曲播放进度顺时针填充。

## 9.2 实现原理

- 使用 `react-native-svg` 的 `Circle` 组件，通过 `strokeDasharray`（周长）和 `strokeDashoffset`（剩余长度）绘制进度弧
- 底层是一个半透明完整圆环（`opacity: 0.15`），上层是动态进度弧
- 进度数据来自 `useProgress()`（订阅 `src/store/player/hook.ts`）
- 旋转 -90° 使起点从顶部开始（默认 SVG 从 3 点钟方向开始）

## 9.3 动画行为

```ts
Animated.timing(progressAnim, {
  toValue: progress,
  duration: isJump ? 200 : 1000,  // 跳跃 >5% 时快速过渡(200ms)，否则跟随(1000ms)
  easing: Easing.linear,
  useNativeDriver: false,          // SVG 属性不支持 native driver
})
```

- 进度变化 ≤5% 时：1000ms 线性跟随（与真实播放进度一致）
- 进度跳跃 >5% 时（用户拖拽进度条）：200ms 快速过渡

---

# 十、数据同步与备份恢复

## 10.1 本地备份与恢复

**实现文件**：`src/screens/Home/Views/Setting/settings/Backup/actions.ts`

### 导出（备份）

调用 `handleExportList(path)` 将数据打包为 `.lxmc` 文件保存到指定目录：

```ts
// 导出的数据结构（allData_v3 格式）
{
  type: 'allData_v3',
  data: {
    lists: {          // 所有歌单（默认/喜欢/用户自建/临时）
      defaultList,
      loveList,
      userList: [...],
      tempList,
    },
    playHistory: [],  // 播放历史
    downloadTasks: [], // 下载任务（已规范化，只保留必要字段）
    settings: {},     // 设置（过滤敏感字段）
    userApis: {       // 自定义用户 API
      list: [...],
      scripts: {},
    },
  }
}
```

**敏感字段过滤**（`syncHelpers.ts`）：`common.wy_cookie`、`common.wy_serpapi_key`、`sync.webdav.password` 在导出/同步时自动剔除。

### 导入（恢复）

调用 `handleImportList(path)` 读取 `.lxmc` 文件，支持多种历史格式：

| 格式 type | 说明 |
|---|---|
| `defautlList` | 仅默认列表（旧格式，拼写错误） |
| `playList` / `playList_v2` | 仅歌单（旧/新版） |
| `allData` / `allData_v2` | 全量数据（旧/新版） |
| `allData_v3` | 全量数据（当前格式，含 playHistory/downloadTasks/settings/userApis） |
| `playListPart` / `playListPart_v2` | 单条歌单导入 |

导入时会弹出确认对话框，若本地已存在同名歌单则提示是否覆盖，支持重命名新建。

### 新增设置是否可备份/恢复？

- **可以**。`allData_v3` 格式导出的是完整的 `settings` 对象（经过敏感字段过滤），任何已登记进 `DEEP_KEYS` 白名单的设置项都会随备份一起导出。
- 恢复时调用 `updateSetting(filterSensitiveSettingsForSync(data.settings))` 全量写回。
- **前提**：新增设置必须在 `defaultSetting.ts` 中设置默认值，并在 `setting.ts` 的 `DEEP_KEYS` 中登记，否则该值不会被持久化，也不会在备份中出现。

## 10.2 WebDAV 数据同步

**实现文件**：`src/core/sync/webdavSync.ts` + `src/utils/webdav.ts`

### 同步对象

WebDAV 同步分为两个独立文件：

| 文件（相对路径） | 内容 |
|---|---|
| `{path}/playlists.json` | 歌单 + 播放历史 + 下载任务（`ListsSyncFile` 格式） |
| `{path}/settings.json` | 设置（过滤敏感字段） |
| `{path}/user_apis.json` | 自定义 API 列表及脚本 |

### 同步流程

1. **检测网络**：HEAD `gstatic generate_204`（3s 超时），断网时跳过上传
2. **本地优先策略**：比较远程 `lastModified` 与本地修改时间，谁更新就用谁的覆盖另一方
3. **操作队列（`opQueue`）**：冲突时生成 `ListOperation` 写入队列，下次同步时按队列执行合并
4. **自动同步**：歌单变更触发 `markListsChanged()`，经 3 秒防抖后异步上传
5. **手动同步**：设置页提供「立即同步歌单」「上传设置与音源」「下载设置与音源」「上传歌单」「下载歌单」五个按钮

### 与本地备份的区别

| 维度 | 本地备份（.lxmc） | WebDAV 同步 |
|---|---|---|
| 触发方式 | 用户手动导出/导入 | 自动（3s 防抖）+ 手动触发 |
| 双向同步 | 否（导入覆盖本地） | 是（比较时间戳决定方向） |
| 格式 | JSON（allData_v3） | JSON（按类型分文件） |
| 敏感信息 | 已过滤 | 已过滤 |
| 适用场景 | 换设备/迁移 | 多设备实时保持一致 |

> **注意**：两者备份/恢复的数据内容一致（都是 `getAllDataForSync()` 的结果），差异仅在于触发方式和同步策略。

## 10.3 本地备份与 WebDAV 完全一致的实现方式

本地备份和 WebDAV 同步**共享同一数据源函数** `getAllDataForSync()`，因此两者备份的内容完全一致：

```ts
// src/core/sync/syncHelpers.ts
export const getAllDataForSync = async () => {
  const lists = { defaultList, loveList, userList, tempList }
  const playHistory = await getPlayHistory()
  const downloadTasks = normalizeDownloadTasksForSync(downloadState.tasks)
  const settings = filterSensitiveSettingsForSync(settingState.setting)
  const userApis = { list: [...], scripts: {...} }
  return { lists, playHistory, downloadTasks, settings, userApis }
}
```

- **备份导出**（`actions.ts`）：`exportAllList` → `getAllDataForSync()` → 包装为 `allData_v3` → 写 `.lxmc` 文件
- **WebDAV 上传歌单**（`webdavSync.ts`）：`getAllDataForSync()` → 序列化 → PUT 到远程 `playlists.json`
- **WebDAV 上传设置**（`webdavSync.ts`）：`getAllDataForSync().settings` → PUT 到远程 `settings.json`

因此只要 `getAllDataForSync()` 覆盖的数据范围一致，本地备份和 WebDAV 的内容就是完全等价的。新增数据字段时，只需确保在 `getAllDataForSync()` 中一并收集即可。

---

# 十一、设置板块结构

## 11.1 设置页面布局

设置页是一个**滚动列表**（非分页），所有板块从上到下依次排列，Horizontal 侧栏用 `FlatList`、Vertical 主区域用 `ScrollView` 渲染。每个板块都是一个独立的 `Section` 组件，由 `SETTING_SCREENS` 数组控制显示顺序。

**定义文件**：`src/screens/Home/Views/Setting/Main.tsx`

```ts
export const SETTING_SCREENS = [
  'basic',           // 基本设置
  'source_manage',   // 音源管理
  'equalizer',       // 均衡器
  'audiofx',         // 音效
  'theme',           // 主题
  'platform',        // 平台登录
  'player',          // 播放设置
  'lyric_desktop',   // 桌面歌词
  'search',          // 搜索设置
  'list',            // 列表设置
  'download',        // 下载设置
  'sync',            // 同步设置
  'backup',          // 备份恢复
  'other',           // 其他
  'version',         // 版本信息
  'about',           // 关于
] as const
```

## 11.2 各板块说明

| 序号 | ID | 标题 | 主要功能 |
|---|---|---|---|
| 1 | `basic` | 基本设置 | 逐字歌词、新旧 UI、自动播放、语言、字体大小、横屏模式、抽屉位置、导航菜单等 |
| 2 | `source_manage` | 音源管理 | 自定义用户 API 添加/编辑/导入导出 |
| 3 | `equalizer` | 均衡器 | 图形 EQ，基于系统 `EqualizerModule`，按设备实际段数渲染滑块，支持预设/自定义预设保存 |
| 4 | `audiofx` | 音效 | 低音/高音/立体声/等响度/混响，基于系统 `AudioFxModule`，挂播放器会话 |
| 5 | `theme` | 主题设置 | 主题切换、自动主题、动态背景、字体阴影、背景图不透明度、各容器不透明度、圆角等（详见第八章） |
| 6 | `platform` | 平台登录 | QQ/网易云/酷狗等平台的 Web 登录入口 |
| 7 | `player` | 播放设置 | 封面圆形、旧播放器样式、滑动切歌、蓝牙歌词、缓存验证、自动换源策略、音质选择等 |
| 8 | `lyric_desktop` | 桌面歌词 | 显示/隐藏、字体大小、最大行数、位置、主题、单行模式等 |
| 9 | `search` | 搜索设置 | 搜索源过滤、哔哩哔哩多页、历史记录、热门搜索、音质显示最高等 |
| 10 | `list` | 列表设置 | 显示专辑名、区间、点击播放整歌、自动收藏每日推荐等 |
| 11 | `download` | 下载设置 | 启用下载、并发数、路径、写标签/歌词/罗马音/封面/别名、文件名格式等 |
| 12 | `sync` | 同步设置 | WebDAV 服务器配置（URL/用户名/密码/路径）、同步开关、上传/下载按钮、历史 |
| 13 | `backup` | 备份恢复 | 歌单本地导入/导出（`.lxmc` 文件）、未来可扩展全量备份 |
| 14 | `other` | 其他 | 资源缓存/元数据缓存清理、dislike 列表管理、日志查看 |
| 15 | `version` | 版本信息 | 版本号、自动检查更新开关 |
| 16 | `about` | 关于 | 应用介绍、开源协议等 |

## 11.3 如何添加新的设置板块

### 步骤 1：创建设置页组件

在 `src/screens/Home/Views/Setting/settings/` 下新建目录，至少包含 `index.tsx`：

```ts
// src/screens/Home/Views/Setting/settings/MyNewSection/index.tsx
import { memo } from 'react'
import Section from '../../components/Section'
import { useI18n } from '@/lang'
import MySettingItem from './MySettingItem'

export default memo(() => {
  const t = useI18n()
  return (
    <Section title={t('setting_my_new_section')} sectionId="setting_my_new_section">
      <MySettingItem />
    </Section>
  )
})
```

### 步骤 2：注册到板块列表

在 `src/screens/Home/Views/Setting/Main.tsx` 中：

1. 在 `SETTING_SCREENS` 数组末尾追加新 ID（`as const` 会自动推断类型）
2. 在 `switch (id)` 和 `FlatList` 的 `ListItem` 中追加对应的 `case` 分支

```ts
// 在 SETTING_SCREENS 中追加
export const SETTING_SCREENS = [
  ...
  'my_new_section',  // 新增
] as const

// 在 switch 中追加（两个文件 Main.tsx 和 Vertical/Main.tsx 都要改）
case 'my_new_section':
  return <MyNewSection />
```

### 步骤 3：在 i18n 文件中添加文案

在 `src/lang/zh-cn.json` 和 `src/lang/zh-tw.json` 中同步添加对应文案 key。

### 步骤 4：新增设置项（如适用）

- 在 `src/config/defaultSetting.ts` 中添加默认值
- 在 `src/config/setting.ts` 的 `DEEP_KEYS` 白名单中登记该 key（否则设置会被静默丢弃）
- 创建独立的 `IsXxx.tsx` 组件，使用 `useSettingValue()` 读取设置、`updateSetting()` 写入设置

---

# 十二、数据同步架构（原第七章，顺延）

- **WebDAV 同步** `src/core/sync/webdavSync.ts` + `src/utils/webdav.ts`：歌单、播放历史、设置的双向同步，含操作队列（`ListOperation`）与冲突处理。
- **OneDrive** `src/core/oneDrive/`：OAuth 设备码授权、上传会话、增量同步。
- **list_sync / dislike_list_sync**：歌单与过滤规则的跨端同步协议（`sync.d.ts` / `list_sync.d.ts`）。
- **小爱协同** `src/core/xiaomusic/` + `src/core/xiaoaiService.ts`：歌单队列单例 + 扩展语音指令（play_index/next/prev/playlist_play/playlist_search/singer_play），UI 入口见各歌单「更多」菜单与 `XiaoaiSpeaker` 控制面板。
- **QQ / 网易 / 酷狗在线同步**：登录态（`musicSdk/*/user.js`）+ cookie 守卫（`useCookieGuard`）。

---

# 十三、国际化（原第八章，顺延）

- 文案集中在 `src/lang/zh-cn.json` 与 `src/lang/zh-tw.json`，经 i18n-ally 管理。
- 使用 `useI18n()`（图谱核心节点，225 edges）取文案；改动 UI 文案须**繁简双文件同步**。
- 代码层解释逻辑优先用功能性中文名，避免堆叠英文标识符。

---

# 十四、加密与签名（原第九章，顺延）

- **原生加密** `CryptoModule`：RSA/AES，用于用户 API 与敏感数据。
- **网易云** `musicSdk/wy`：接口参数加密（参考 `Yuanma/lx-netease-music-mobile`）。
- **QQ** `musicSdk/tx`：签名 + cookie 登录态（`KgWebLoginModal` 类 Web 登录）。
- **酷狗** `musicSdk/kg/vendors/infSign.min.js`：内置 `infSign` 签名算法（图谱显示 `KC()/mt()` 间接调用）。
- **咪咕** `musicSdk/mg`：缺少 `getMusicUrl`，无法推送至小爱（retry 跳过）。

---

# 十五、二次开发指引（原第十章，顺延）

- **新增音源**：在 `src/utils/musicSdk/` 下建目录，实现 `musicSearch`/`songList`/`user`/`getMusicUrl` 等接口，注册到 `index.js` 与 `options.js`；若需 Web 登录，加 `*.tsx` 登录弹窗。
- **新增设置项**：在 `src/config/defaultSetting.ts` 加默认值；数组/对象类设置 key 必须同步加入 `src/config/setting.ts` 的 `DEEP_KEYS` 白名单，否则会被静默丢弃（不更新、不持久化、不触发事件）。
- **新增原生桥**：Java 实现 `ReactContextBaseJavaModule` + `ReactPackage`，在 `MainApplication` 注册；JS 侧经 `NativeModules.XXX` 调用。原生改动**不可热更**，必须重打包。
- **新增日志**：优先用 `log.info/warn/error`（落盘）；专题日志加 `playerLog`/`searchLog` 并补设置开关；带标签 console 便于 DebugPanel 过滤。
- **主题 / UI**：主题经 `src/theme/themes/createThemes.js` 构建；运行态在 `src/store/theme`。

---

# 十六、已知约束与待办（原第十一章，顺延）

- **仅 Android**：无 iOS 支持。
- **无测试框架**：改动靠人工验证。
- **代理环境**：构建/网络依赖代理，CI 与本地需一致。
- **播放链路 Cookie 缺口**：cookie 失效提示未接入播放错误（见 5.5）。
- **EQ 段数限制**：系统 EQ 段数随设备变化，固定 10 段需移植 Halcyon DSP（见 6.3）。
- **graphify 图谱**：`lx-x/graphify-out/` 为 2026-07-15 快照（commit `28646463`），代码变更后运行 `graphify update .` 刷新。
