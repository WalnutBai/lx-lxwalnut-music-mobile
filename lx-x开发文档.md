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
│     ├─ musicSdk/          # 软件内置平台 SDK：wy / tx / kg / kw / mg / qs / bilibili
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
| `AudioFxModule` / `AudioFxPackage` | 音效：低音/高音/立体声宽度/等响度/混响 |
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
| Android SDK | `D:\Android\Sdk`；compile/target **35**，min **21** |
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
| 本项目（三改） | `lx-x/`（基于 lx-netease-music-mobile） | 在二改基础上扩展多音源（QQ/酷狗/酷我/哔哩/咪咕/汽水）、歌手&专辑搜索、多平台登录、听歌识曲、小爱协同等 |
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

当前软件日志采用统一入口和单行格式，按五个业务组控制可选日志；错误证据和音源测试保持独立保留。

### 3.1 五个可选日志组
- **账号登录日志**：账号、Cookie、Token、验证码、风控、续期、User API 和各平台登录。
- **播放音频日志**：播放器、播放 URL、音质选择、缓存、预加载、音效、均衡器和播放恢复。
- **搜索匹配日志**：搜索请求、多源搜索、歌曲匹配、结果解析和备用音源。
- **同步备份日志**：LX 同步、WebDAV、备份上传下载、恢复和冲突合并。
- **小爱控制日志**：小米云控、对话 API、歌单推送、设备状态、暂停/恢复、音量和保活。

`common.isEnableLog` 是总开关；业务开关为 `common.isEnableAccountLog`、`common.isEnablePlayerLog`、`common.isEnableSearchLog`、`common.isEnableSyncLog`、`common.isEnableXiaoaiLog`。

所有可选 `info/warn` 均经过统一入口：先判断总开关，再按业务前缀或稳定关键词归类；无法归类的可选日志只受总开关控制。普通 `info` 仅保留失败、异常、重试、超时、状态、解析、校验等证据，开始、成功、参数回显、心跳和重复状态不写入文件。

### 3.2 统一格式与安全规则
- 日志输出为“时间 + 级别 + 单行消息”，多余空白和换行被压缩。
- 对象、数组、Error 统一序列化；循环引用写为 `[Circular]`。
- Cookie、Token、密码、验证码、QIMEI、签名、手机号等字段统一写为 `[REDACTED]`。
- 错误堆栈保留，敏感字段先脱敏；超过 5 MB 清空，查看最多读取最近 1 MB。

### 3.3 错误日志（始终保留）
- `log.error(...)` 和 `console.error(...)` 写入 `temporaryDirectoryPath/error.log`，不受总开关或五个业务开关影响。
- JS / Native 未处理异常进入错误日志；错误证据不能因关闭日志而丢失。

### 3.4 音源测试日志（固定保留）
- `sourceTestLog` 独立写入 `source_test.log`，只保留失败、异常、超时、拒绝、无效结果。
- 不受总开关和五个业务开关影响。

### 3.5 外部调试输出
- `console.log/warn` 统一进入可选日志入口；生产环境不再直接输出普通控制台日志。
- 开发期错误额外通过 `###RN_DEBUG_START###...###RN_DEBUG_END###` 转发，转发前经过同一套脱敏格式化。
- Android 原生日志与 JS `error.log` 独立。

### 3.6 明确不属于普通日志的内容
- `bootLog` 仅用于启动失败弹窗的内存缓冲。
- 不再保留公告、播放音质、本地音质、歌单加载、插件、小米云等独立开关；小米登录归账号登录日志，小米云控制归小爱控制日志。

---

# 四、软件的所有功能

## 在线与本地播放
- **在线听歌**：多音源（网易云 wy / QQ tx / 酷狗 kg / 酷我 kw / 咪咕 mg / 汽水 qs / 哔哩 bilibili）在线播放，自动选源与失败恢复。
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
- **音源测试**：测试第三方音源的最高支持音质与实际可用状态（`SourceTest`）；当前测试列表仍是 kw / kg / tx / wy / mg，不包含内置汽水 qs。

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
- **咪咕** `musicSdk/mg`：搜索、歌单、歌词、封面由内置 SDK 实现；播放 URL 通过 `apis('mg')` 进入当前用户 API 适配器，不能把两类能力混为一谈。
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

---

# 十七、开发踩坑记录与核心铁律

> 本章汇总 2026-07 ~ 2026-08 真机开发中踩过的坑、根因、修复方式与必须遵守的纪律（来源：项目 `.workbuddy/memory/` 全部开发记录）。排错时优先看对应小节。

## 17.1 构建 / 打包 / 热更新（最高频雷区）

| 现象 | 根因 | 解决 / 铁律 |
|---|---|---|
| 改了原生 Java 但手机没变化 | 原生改动**不能热更** | JS 改动可 Fast Refresh；Java 改动必须重打包 + 重装 + 冷启动 App 进程（Reload 只重载 JS） |
| debug 正常、release 崩溃 | 打 release 没先 `clean`，Gradle 构建缓存把旧 `.class`（不同方法签名）打进包，出现"5 参幽灵" | **release 包必带 `clean`**（如 `gradlew clean assembleRelease`），否则 debug/release 行为不一致 |
| `gradlew -p android assembleDebug` 报 `..\package.json 找不到` / `xargs: environment is too large` | `build.gradle` 里 `new File("../package.json")` 依赖**启动 cwd**，非项目目录 | gradlew 必须 `cd android/` 后运行，不要用 `-p` 参数 |
| 给 `@ReactMethod` 加参后崩 | 只改了 Java，漏改某处 JS 调用点（含桥接层如 `lyricDesktop.ts`） | 加参时**所有 JS 调用点同步改**；参数不匹配必崩 |
| 报 `Cannot read property 'xxx' of undefined` 且栈在第三方库内部 | 旧二进制没打进新原生依赖（如 Skia/MediaStore/.so） | 新增原生依赖后，光跑 Metro 不够，必须 `adb install` 含该库的 debug APK |
| 后台打包"完成了"但对话里没通知、任务变 not found | 后台任务通知不稳定 | 核查 `android/app/build/outputs/apk/{debug,release}/` 目录是确认成功的可靠方式 |
| 原生模块加后台线程池后仍卡 | 只 Reload 没重装 | 原生模块改动（如 ExecutorService 线程池）必须整包重装 + 重启 App |

## 17.2 设置合并 DEEP_KEYS 白名单

- **铁律**：`src/config/setting.ts` 的 `mergeSetting` 中，**非原始类型（数组/对象）设置值只有 key 在 `DEEP_KEYS` 白名单才合并**，否则 `shouldSkip=true` 静默丢弃（内存不更新、事件不触发、不持久化）。新增任何"数组设置 key"必须同时加 `DEEP_KEYS`。
- DEEP_KEYS：`navStatus/navOrder/sectionExpandedStatus/failureStrategy/enabledSources/navGroupExpanded/navGroupOrder/navFlatOrder/navGroupVisible/common.localMusic.scanFolders/common.localMusic.blockFolders`（布尔/数字/字符串是 primitive 不受限）。
- **真实事故**：「添加文件夹不持久」根因就是 `common.localMusic.scanFolders` 漏登 DEEP_KEYS；`defaultSetting.ts` 曾多次出现重复键（`isEnableWebDAVLog`、`isEnableAudioOffload` 各两次且值冲突），后者覆盖前者导致默认错——提交前务必 grep 查重复键。

## 17.3 音频 / 音效（最复杂、最易翻车）

### 图形均衡器（系统 EQ）
- 基于 `android.media.audiofx.Equalizer`，**频段数/频率由设备 ROM 决定**，应用层只能读不能改；用户设备实测仅 **5 段**（60/230/910/3600/14000Hz）。
- 会话策略：播放开始 `setSessionId(播放器会话)` 挂载；未播放用 keep-alive 静音 `AudioTrack` 占位。⚠️ **`setSessionId(0)` 在 Stopped/None 时会 `releaseSessionEffects()` 销毁音效**（EQ 无此逻辑），务必移除该分支。
- 坑：① `onStateChange` 误标 async 致 `unsub is not a function`；② 预设切换跨桥竞态（改原生原子 `getPresetLevels`）；③ disabled EQ / 保活会话 `usePreset` 抛错 → 内置 `PRESET_CURVES` 兜底（按设备段数插值）；④ EQ 频率 `60000` 显示成 `60kHz`（阈值 `>100000` 应改 `>20000`）；⑤ 点预设只刷滑块不下发原生（补 `setBandLevel` 循环）。

### 高音（DynamicsProcessing）铁律
- ⚠️ `Config.Builder` **9 参数真实顺序** = `variant, channelCount, preEqInUse, preEqBandCount, mbcInUse, mbcBandCount, postEqInUse, postEqBandCount, limiterInUse`（preEq→**mbc**→postEq→limiter，别按直觉写成 preEq→postEq→mbc）。权威出处：`Android/Sdk/sources/android-36/.../DynamicsProcessing.java:1638`。
- 「高音一开就电流」首因即参数错位：误开未配置 MBC 压缩器 + postEq 没启用 + limiter 关闭。正确写法 `(0, ch, false,0, false,0, true,2, true)`。
- ⚠️ **`EqBand` 是 peak 滤波器，不是 shelf/搁架！** 所谓"高频搁架"实际是在某中心频率做 peak boost。44.1k 采样率下 20kHz 已逼近 Nyquist(22.05kHz)，此处 boost 极易自激振荡 → 高频嘶嘶/电流（**二次真因**）。做高音应把峰值移到 ~12kHz，或增益≈0 时直接跳过 DP（不 setEnabled）。
- ⚠️ `EqBand(enabled=false)` 是**静音该频段**（非旁路）——做搁架所有频段都 `true`，不想要动的频段用 `gain=0`。
- **AudioEffect 通用铁律**：先下发参数配置、最后 `setEnabled`；catch 里强制 `setEnabled(false)` 兜底，否则留下"已启用但未配置"的效果直接出噪声。
- **同会话单实例**：每种 AudioEffect 类型每音频会话仅一个实例。高音(DynamicsProcessing) 与图形 EQ(Equalizer) 类型不同可共存；但高音若误用 Equalizer 会与图形 EQ 冲突拖垮整条链。
- **诊断是否真生效**：`dp.getConfig()` 回读 `isPreEqInUse()/isMbcInUse()/isPostEqInUse()/isLimiterInUse()/getPostEqBandCount()`，再 `cfg.getPostEqByChannelIndex(c).getBand(b).toString()`、`cfg.getLimiterByChannelIndex(c).toString()`（**Config 取 limiter 是 `getLimiterByChannelIndex(int)`，无 `getLimiter()`**）；下发后 `dp.getPostEqBandByChannelIndex(ch,b).toString()`。方法名以 `javap -classpath android.jar 'android.media.audiofx.DynamicsProcessing$*'` 为准，避免编译失败。
- `Spatializer`（API 31）应用层只读、无 `setEnabled`，且直接引用会导致 API 30 及以下在加载原生模块时抛 `NoClassDefFoundError`；空间音频 UI 删除后，原生桥也不得保留该类型引用。

## 17.4 UI / 渲染

| 现象 | 根因 | 解决 / 铁律 |
|---|---|---|
| 列表只渲染 12 首 | `LIST_ITEM_HEIGHT` 54→70、`removeClippedSubviews` 移除、`keyExtractor`、`extraData` 多因素；首帧 `visibleLength=0` 时停在初始 12 项 | 全局补丁 `src/utils/listRenderLog.ts`（避开刷新窗口读 `this.props`，用 `_vlCache`） |
| 暗色主题整体变亮 | `PageContent` 把"主题自带 bg-image"也算进 `hasBg`，导致 `c-main-background` 半透明蒙版被去掉 | 用 `typeof themeBg === 'string'` 区分（内置图是 require 的 number，自定义图是 file:// 字符串）；`c-main-background` 是暗色主题暗度来源，背景图改动不得让它对内置主题失效 |
| 侧边栏卡死 / 二次打不开 | `DrawerLayoutFixed` 初始 `drawerWidth=0`；`onDrawerStateChanged` 读 `event.nativeEvent` 可能为 undefined 崩；`isOpenRef` 布尔锁 + `onDrawerClose` 不可靠不复位 | 用 `useWindowDimensions` 初始化 `drawerWidth`；读 nativeEvent 前判空；用状态驱动而非 ref 锁 |
| 音效滑块跳位 | 内联 `SliderRow/Module` 每次重渲染重建→受控 Slider 反复卸载重挂 | 提升到**模块作用域**（通过 `styles={styles}` 传样式） |
| 切 Tab 后视图/序号模式丢失 | `LocalMusic/index.tsx` 路由条件渲染（`activeTab===x ? <Tab/> : null`）切 Tab 卸载、useState 销毁 | 跨 Tab/页面 UI 状态须**模块级持久化**（`uiPrefs.ts`：模块内存 + AsyncStorage） |
| 逐字歌词对齐错位/缺字 | 自定义 Text 组件的 `StyleSheet.compose` 把数组 style 嵌套丢失属性 | 避免数组 style 多层 compose；统一用单一对象 |
| 进/出播放详情闪竖→横 | 全局 `registerComponentDidAppearListener` 异步 `setScreenOrientation('auto')` 覆盖掉可视化应有的横屏 | 屏幕方向各自控制，勿全局异步覆盖 |
| "卡片外有蒙版" | 真因在顶层容器 `PageContent` / Android 原生窗口背景，而非卡片自身 | 排查蒙版类先看顶层容器，别在卡片/列表/抽屉浪费时间 |
| 侧边栏分组关闭丢新项 / 排序与横滑脱节 | 分组关闭读 `navFlatOrder`，横滑 PagerView 永远读 `navOrder`；mergeSetting 后处理只补 `navOrder` 漏 `navFlatOrder` | 两排序数组消费点必须全部统一补位 |

## 17.5 桌面小部件（4×1 / 4×2）

- ⚠️ **不能热更**：RemoteViews 编译进 APK、跟随系统安装，改样式必须重装。App 内预览 ≠ 真桌面 widget。迭代：先改 `widget_preview.html`（严格 **250×110px 1:1 真机高度，禁放大**）确认，再打包。
- ⚠️ **标准高度**：4×2 `minHeight=110dp`、4×1 `minHeight=70dp`，任何元素必须完整显示（68dp 封面 + 三行在 110dp 下每块仅 ~30dp，必截断）。
- **圆角**：RemoteViews `ImageView` 圆角必须在 Java 端 `getRoundedBitmap()` 裁剪，**绝不能加 background shape 蒙版**（露白方）。默认封面 `getDefaultRoundedArtwork` 裁 `ic_launcher`。
- 数据链路：JS `updateWidget` → `MusicWidgetModule` → `MusicWidgetProvider`；进度每 5s `BackgroundTimer` 推送；按钮 `PendingIntent`→`INTERNAL_` 广播→module emit；进度条只显不可拖。
- 进度条"一帧一帧跳"：根因 `playList.ts` 进度推送间隔 `5000ms`、无独立时钟 → 缩短推送间隔或前端插值。

## 17.6 主题 / 图片导出

- 图片命名 `{themeId}_{portrait|landscape}_{timestamp}.{ext}`，落盘 `theme_images/`，`config.extInfo` 存完整 `file://` URI。磁盘文件名**不含 `_dark`**，zip 内名 `portrait_dark/landscape_dark` 是导出时才加。
- ⚠️ **导出 file:// 前缀 bug**：`exportThemeToFile` 须 `imgPath.slice(7)` 去 `file://` 再交 `RNFS.readFile`，否则 Android 抛 ENOENT 被 catch 清空 → 图片不进 zip。
- ⚠️ **另存为新主题死链 bug**：`handleSaveNew` 须把亮暗×竖横 4 张从旧路径复制到新 id 文件，源不存在则清空引用；否则旧主题删除后引用变死链。

## 17.7 音源 / API / 签名

- **网易云 CK（cookie）直连已全部注释禁用**（判定不可用）；曾因批量下载强制走 CK 导致非会员报错，已修。
- **QQ 逐字歌词 QRC —— 纯手机端（架构铁律）**：逆向接口 + 伪造签名塞 App 直访官方 `musics.fcg`，**严禁"电脑跑 api-server 让手机连"**。解密 `qrcDecrypt(hex)`：hex→8 字节块**非标准 TripleDES-ECB(无填充)**→`pako.inflate`→utf8；易错点 `bitnum_intl` 必须无符号右移 `>>>`。沙箱 IP 被 QQ 拦截，**须真机**。
- 酷狗登录 bug：多账号绑定场景应引导用户填 Kugou ID，而非直接返回原始错误。
- **本地歌被当在线歌联网播放**（离线无法播放）：根因 `getMusicPlayUrl` 优先取 `meta.toggleMusicInfo`（本地歌自动匹配的在线版）取在线 URL，离线全失败 → 重大 bug 已修。
- 本地路径坑：文件路径缺 `file://` 前缀 / percent-encode → Android 当 URI 解析 `%` 非法 → `FileNotFoundException`；文件名含特殊字符（`%`、`()`、空格、非 ASCII）播放/封面失败。
- 内嵌封面：RN `<Image>` 只能 `file://` 或 `http(s)`，无法直接读 mp3 内嵌 APIC；原生 `readPic` 抠出独立图片文件返回路径；缓存路径被清后 `meta.picUrl` 仍指向旧路径 → ENOENT 封面不显示。
- Cookie 失效提示未接入播放链路（已知体验缺口）。

## 17.8 小爱协同 / 小爱音箱

- 锁屏后小爱音箱完全不交互（语音点歌轮询被系统挂起）→ 需保活/唤醒策略。
- 歌单播放模式按钮状态不记录（纯内存变量未持久化）→ 模块级持久化。
- 歌单名 HTML 实体乱码（推送链路 0 处解码）→ 全链路解码。
- 歌单播完不自动连播下一首（轮询状态不可靠）→ 改为**基于时长的定时器**（对齐原项目 xiaomusic）。
- 列表定位回弹（内层 FlatList + `getItemLayout` 高度误差）→ 移除嵌套虚拟化、非虚拟化百行。
- 推送 B 站显示"播放失败"：根因**不是防盗链**（手机 vs 推送同歌实测推翻），勿再走 referer 透传错误修复。
- 侧边栏按钮改矢量图标 + 文案统一 `xiaomusic_*` 前缀 i18n（繁简双文件）。

## 17.9 公告（Announcement）数据源

- 优先级（`src/utils/announcement.js` `getAnnouncementInfo`）：① `BETA_MODE=true` → JS 硬编码 `betaAnnouncement`（当前生效，不读 json/不联网）；② `BETA_MODE=false && TEST_MODE=true` → 本地 `publish/announcement.json`；③ 否则远程仓库。
- 改公告 = 改 `betaAnnouncement`（title/announcementId/content 数组）。`content` 是字符串数组=多页：content[0]=当前版本，**content[1]=全部历史版本合并页（禁止拆第三页）**，换版自增 `announcementId`（如 `beta_260729`）确保重弹。
- 渲染器 `AnnouncementModal.tsx` 自研逐行 markdown（##/###、列表、`>`、`code`、粗体；代码块可复制）。
- 调试坑：debug 弹不出（`announcement.ts` 崩溃，`content` 是数组却调 `.substring` 抛 TypeError 被吞 → 永不调 showModal）。

## 17.10 内置平台 SDK 与用户自定义 User API 边界（必须遵守）

项目存在两套不同的音源实现，名称相似但职责不同：

### 17.10.1 两类实现

- **内置平台 SDK**：位于 `src/utils/musicSdk/<source>/`，由软件随包提供。负责各平台的搜索、歌单、歌词、封面、详情以及部分播放 URL 逻辑。聚合入口为 `src/utils/musicSdk/index.js`；当前平台包括 `kw`、`kg`、`tx`、`wy`、`mg`、`qs`、`bilibili`。
- **用户自定义 User API**：由 `src/core/userApi.ts` 与 `src/core/init/userApi/index.ts` 加载运行。插件通过 `info.sources[source].actions` 声明 `musicUrl`、`lyric`、`pic` 等能力；运行时的 `global.lx.qualityList` 表示当前用户 API 播放能力和音质声明。

### 17.10.2 资源路由铁律

- 在线平台歌曲的**辅助歌词/封面/搜索/歌单**，默认走 `musicSdk[source]` 的内置实现。不得用 `global.lx.qualityList`、`getUserApiAdapter`、`getConfiguredUserApiId` 或用户插件是否声明平台，过滤或决定这些内置资源候选。
- 在线平台歌曲的**播放 URL**，必须根据该平台的真实实现判断：`qs` 的播放由内置 `musicSdk.qs` 完成；`kw`、`kg`、`tx`、`wy`、`mg` 的播放入口目前部分经 `apis(source)` 进入当前用户 API 适配器。播放能力判断与歌词/封面能力判断不是同一张表。
- **本地/OneDrive 歌曲**当前存在历史 `apis('local').getMusicUrl/getLyric/getPic` 入口，表示先尝试用户 API 的 `local` 适配能力，再回退内置跨平台匹配；修改本地资源链时必须明确这是独立的历史契约，不能套用在线平台歌曲规则。
- QQ 内置 SDK 在缺少 `albumId` 时会从 `tx` 的 `apis('tx').getPic` 回退；这是缺字段的特殊回退路径，不能据此把所有内置歌词/封面都视为用户插件资源。

### 17.10.3 灰显、音源测试与汽水

- `src/screens/Home/Views/Mylist/MusicList/ListItem.tsx` 的灰显由 `useAssertApiSupport` 控制；`global.lx.qualityList[source]` 只表示当前播放 URL 能力。`local`、`bilibili` 有专门豁免；`qs` 由 `debug.enableQishui` 控制，启用时是内置可用源，关闭时不可用。
- `SourceTest` 当前使用五个平台列表和 `global.lx.qualityList`，所以不会自动覆盖内置汽水；若扩展测试，必须为内置 SDK 能力与 User API 播放能力分别建模。
- 汽水播放接口可能返回普通 MP4 或带 `PlayAuth` 的加密音频：无 `PlayAuth` 直接把下载文件交给播放器，有 `PlayAuth` 才调用 Android `SodaDecrypt`；不能看到 `SodaDecrypt` 就假定所有汽水音频都必须解密。

### 17.10.4 辅助候选与换源日志

- `getOtherSource()` 是内置平台之间的匹配搜索，按歌名、歌手、专辑、时长分级匹配；它不是用户插件搜索。
- `getOnlineOtherSourcePicUrl()` 与 `getOnlineOtherSourceLyricInfo()` 只应尝试内置候选的 `getPic/getLyric`。两者曾复用同一条 `try toggle to:` 日志，日志必须结合调用链解读，不能当成音频已经切源。
- `tryUserDefinedSourceToggle()` 是播放失败时的用户 API 换源策略，但当前实现同时把 `userApiState.list` 与 `musicSdk.sources` 放入一个列表；日志中的“插件”可能实际指内置平台 SDK。修改此处时要区分 User API ID（如 `user_api...`）与平台 ID（如 `mg`、`qs`）。

### 17.10.5 今日已确认的边界事故

- 在线平台辅助歌词/封面曾错误加入 `assertApiSupport` 过滤，已撤销；该过滤会把内置资源错误地绑定到用户播放插件能力。
- 汽水曾因未写入 `global.lx.qualityList` 被歌曲列表灰显；现由 `debug.enableQishui` 单独决定显示支持状态。
- 汽水搜索单源结果曾未写回 `listInfo.list`，导致首屏返回成功但后续反复请求 `page=1/cursor=0`；现已修复为首屏覆盖、后续分页追加。
- `mg/lyric.js` 曾因对象方法之间缺少逗号阻塞 Metro；已修复。

### 17.10.6 审计出的遗留风险

- **用户插件与内置平台混合列表**：`src/core/music/utils.ts:578-720` 的“切换插件”列表和日志概念混合，影响重试次数、日志含义和故障定位；不要把它当作纯 User API 列表。
- **本地/OneDrive 的 `local` User API 入口**：`src/core/music/utils.ts:240-342`、`src/core/music/local.ts`、`src/core/oneDrive/music.ts` 仍会优先请求 `apis('local')`；这是现存历史行为，若产品要求完全内置化，必须单独迁移并验证，不能通过修改在线歌曲辅助链解决。
- **SourceTest 遗漏内置汽水**：`src/utils/sourceTest/constants.ts:3-9` 没有 `qs`，支持摘要也只读 `qualityList`；这属于测试模型遗漏，不代表汽水搜索或播放一定不可用。
- **辅助候选日志缺少资源类型**：歌词和封面共用 `try toggle to:`，排查时必须同时看 `getOnlineOtherSourcePicUrl` / `getOnlineOtherSourceLyricInfo` 调用栈。

---

 ## 17.10 调试 / 日志 / 验证
## 17.10 调试 / 日志 / 验证

- 原生日志：`adb logcat -s AudioFxModule` / `EqualizerModule`；RN 日志经 `###RN_DEBUG_START###/###RN_DEBUG_END###` 标记供电脑面板抓取。
- **日志不截断铁律**：URL/响应/cookie 完整输出，不 `slice(0, N)`。
- **诊断日志价值在"可定位根因的证据密度"，而非表面数字**：只给 should/actual 计数无法定位（用户原话："你添加这个东西，能帮助你辅助吗？你能看到它应该加多少手机芯、加多少水，就能定位他妈的错误了吗？"）。做任何诊断默认抓内部状态 + 失败原因。
- **Metro 缓存坑**：改 qs 源码 / 删除改名文件后 haste 缓存脏 → App 跑旧包/旧桩（"代码编译过、bundle 里有、但手机不显示"= Metro 喂旧包）。修法：杀 8081 + 清 metro-cache + `npm run start -- --reset-cache`。
- **"清空数据就好"是强信号**：根因在运行时状态/调用路径，绝不用"重装新包"敷衍。
- **改 RN 设置/页面类 UI 前，先用 grep 确认"这个文件到底有没有被 import/被渲染"**：死文件（orphan）是隐形陷阱（如误改从未 import 的 `Theme/index.tsx` 毫无效果）。
- 列表相关修复铁律：**"给列表加 X/Y"默认覆盖本地列表 + 在线列表 + 搜索结果 + 歌单详情等多处 FlatList**，不要只做一处。

## 17.11 通用开发铁律（跨项目）

- ⚠️ **打包授权铁律**：用户没说"打包"二字就永远不构建（"清缓存"/"修复"不构成授权）。只有明确含"打包"才算。
- 修 bug = **自行诊断 + 自行实现**（不照搬原项目 `git diff`）；未经允许不得删减代码（尤其调试诊断块）。
- 改 UI 文案必须**繁简同步**（`zh-cn.json`/`zh-tw.json` 双文件，新增/修改 key 两文件同加）。
- 用**功能性中文名**解释函数（playNext→播放下一首），避免堆叠英文标识符。
- 用户给白话文 → 输出**官方化/标准化文案**（不加粗、不啰嗦、不调分类顺序）。
- **已有可复用 UI 入口时，绝不再造并列/独立入口**；要往现有按钮/弹窗合并，不要新开通道。
- 用户说"加/补/改" = 在原有内容**追加或局部修改**，不是替换删除。
- 带空格路径别用 `git -C "$DIR"`（子 shell 取空→误报全文件不一致）；改用 `(cd "$DIR" && ...)` 或抽文件 `diff -r`。
- 禁止自动生成 HTML 预览/效果演示页（浪费 token）。
- 日志分析聚焦报错本身，不解读无关内容。
