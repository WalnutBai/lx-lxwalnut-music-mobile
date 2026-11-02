# AGENTS.md — LX-X Music Mobile

## Environment

- **Node**: v18 (`.nvmrc`), npm >= 8.5.2
- **Java**: 21 (CI uses Microsoft dist; locally `org.gradle.java.home` in `android/gradle.properties` points to `D:\Program Files\Java\jdk-21`)
- **React Native**: 0.73.11 (new arch **disabled** — `newArchEnabled=false`)
- **Android SDK**: compile/target 35 / min 21, NDK 26.1.10909125, Kotlin 1.9.24
- **Entry point**: `index.js` -> `shim.js` (sets `global.Buffer`) -> `src/app.ts` (initializes navigation, core, etc.)

## Key Commands

```
npm run dev                    # Run Android dev (--active-arch-only)
npm run dev:no-flipper         # Same, but skip Flipper (set NO_FLIPPER=1)
npm run start                  # Start Metro with experimental debugger
npm run sc                     # Start Metro + reset cache
npm run rd                     # Launch React DevTools
npm run menu                   # Open RN debug menu via ADB
npm run bundle-android         # Bundle JS + assets into android/
npm run pack:android           # Build release APK (cd android && gradlew.bat assembleRelease)
npm run clear                  # Clean Android build (cd android && gradlew.bat clean)
npm run clear:full             # Git-clean everything except keystore files
npm run build:theme            # Regenerate theme files from src/theme/themes/
npm run publish <version>      # Update changelog version (publish/index.js)
```

## Architecture

- **Framework**: React Native 0.73 + **React Native Navigation** (wix, v7.39.2) — not React Navigation
- **State management**: MobX-style stores under `src/store/` (one subfolder per domain: player, list, search, setting, sync, theme, etc.)
- **Navigation**: `src/navigation/` registers screens via `registerScreens.tsx`; screen components live in `src/screens/` (Home, PlayDetail, SonglistDetail, AlbumDetail, ArtistDetail, Comment, DebugPanel, DownloadManager, SimilarSongs)
- **Core logic**: `src/core/` — music playback, search, lyrics, sync, user API, version, themes, etc.
- **Plugins**: `src/plugins/` — player, lyric, storage, sync plugins (extensible music source SDK)
- **i18n**: `src/lang/` — `zh-cn.json`, `zh-tw.json` via i18n-ally
- **Types**: `src/types/` — ~20 `.d.ts` files covering settings, music, sync, player, themes, etc.
- **Music SDK**: `src/utils/musicSdk/` — pluggable music source adapters (NetEase, QQ, KuGou, Bilibili, etc.)

## Style Conventions

- **Prettier**: single quotes, no semicolons, trailing comma es5, printWidth 100. Prettier is **not** a dependency — run it via `npx --yes prettier@3.3.3 --write "src/**/*.{ts,tsx,js}"`. `.prettierignore` excludes generated files (`src/theme/themes/themes.ts`), build output and temp artifacts. The whole `src/` tree was formatted on 2026-11-03; keep it that way before committing.
- **Editorconfig**: 2-space indent, LF, UTF-8, trim trailing whitespace, final newline
- **Path alias**: `@/` maps to `src/` (Babel + tsconfig)
- **Platform files**: `.android.ts` / `.ios.ts` / `.android.tsx` / `.ios.tsx` extensions resolved by babel-plugin-module-resolver
- **Comments**: do not add comments by default — make the code self-explanatory. If a comment is genuinely necessary it **must be written in English**; **Chinese comments are forbidden** (all ~7.8k Chinese comments were stripped from `src/`, `scripts/`, `android/`, `publish/` on 2026-11-02). Directive-only comments (`eslint-disable`, `@ts-*`, `@license`) may stay even if they carry a Chinese reason.

## Dead Code

- 2026-11-03 sweep: deleted ~90 unreferenced files (legacy `Home/Views` pages superseded by `Vertical/` V4 pages, orphaned settings widgets, unused SDK modules), removed unused imports/exports/local declarations, deleted commented-out code, and ran Prettier over `src/`, `scripts/`, `publish/`. Verified with `tsc --noEmit` (error count did not increase) and `react-native bundle --dev`.
- `src/core/player/playHistory.ts` has no caller (`addPlayHistory` is never invoked) — kept on purpose pending a decision on whether to restore play-history recording.
- Before deleting anything again: grep for the path/identifier first, since there is no dynamic `require()` in `src/` (verified) but `.d.ts` files are ambient and must not be treated as orphans.

## Build / CI Gotchas

- **Metro patches `react-native-track-player` Java** via `patchMediaLayout.js` (run as `postinstall`): swaps REWIND/SKIP_TO_PREVIOUS order in notification metadata, removes notification timestamp. If you touch the track player dependency, re-run postinstall or apply the patch manually.
- **`react-native-buffer`** is explicitly aliased in `metro.config.js` — do not remove.
- **Console removal**: `transform-remove-console` strips all `console.*` in production builds except `error` and `warn`. During development, console is patched by `src/app.ts` to emit structured logs with `###RN_DEBUG_START###` / `###RN_DEBUG_END###` markers for the Python debugger tool.
- **CI** (`.github/workflows/release.yml`): pushes to `main` trigger Android build + GitHub Release. Uses `actions/checkout@v4`, custom `setup` composite action (Node 18, Java 21, npm ci). Keystore secrets via GitHub Secrets. Release notes pulled from `publish/changeLog.md` (first section only).
- **Gradle JVM args**: `org.gradle.jvmargs=-Xmx4096m` in `android/gradle.properties`. CI strips hardcoded `org.gradle.java.home` before building.

## Important Constraints

- **No iOS support** — only Android target (no `ios/` directory, `.ios.` extensions unused)
- **No test framework** configured — `test.js` is a standalone AES/RSA crypto experiment, not a test suite
- **Sync / backup** features marked as not fully tested in README — handle with caution
- **Keystore files** excluded from git (`Walnut.jks`, `keystore.properties`) — do not commit
- **`node_modules/`** is gitignored; use `npm ci` not `npm install` for reproducible builds
- **`package-lock.json`** is the lockfile (not yarn/pnpm)

## Known Bugs (Do Not Reintroduce)

- **`SearchResultList.tsx` `hasMore` uses hardcoded `page * 30`** — but real page sizes are 20 (wy/tx singer&album) and 10 (kg singer). Causes premature stop, users miss last page. Fix: replace `result.total > (page * 30)` with `page < result.allPage` (allPage is already correctly computed by each musicSearch module).

## XiaoAI 歌单推送 & 语音控制

声音控制歌单功能通过歌单队列管理 + 扩展语音指令实现。

### 架构

- **`src/core/xiaomusic/xiaomiPlaylistService.ts`** — 歌单队列单例，管理当前推送的歌单、播放索引
  - `pushPlaylist(list, name)` — 推整个歌单（从第0首开始）
  - `playIndex(n)` / `playNext()` / `playPrev()` — 索引播放/上下曲
  - `getCurrent()` — 当前播放信息
- **`src/utils/voiceCommandHandler.ts`** — 扩展 `VoiceCommandType`：
  - `play_index` — "播放第X首" / "第X首"
  - `play_next` / `play_prev` — "下一首" / "上一首"
  - `playlist_play` — "播放列表X" / "播放歌单X"（匹配本地列表名）
  - `playlist_search` — "在线歌单X" / "搜歌单X"（搜索并推送在线歌单）
  - `singer_play` — "播放歌手X"（搜索歌手歌曲，推送为歌单）
- **`src/core/xiaoaiService.ts`** — 处理所有新指令类型:
  - `play_index`/next/prev → `playlistService.playIndex/Next/Prev`
  - `playlist_play` → 搜索本地列表名 → `getListMusics` → `pushPlaylist`
  - `playlist_search` → `musicSdk[source].songList.search` → `getListDetail` → `pushPlaylist`
  - `singer_play` → `musicSdk[source].musicSearch.searchSinger` → `artist.getSongs` → `pushPlaylist`

### XiaoaiSpeaker 控制面板

- **`src/screens/Home/Views/XiaoaiSpeaker/index.tsx`** — 小爱音响控制面板
  - 小米账号 / 音箱设备设置
  - 语音服务开关 + 保活
  - 正在播放卡片（封面、歌名、歌手、平台 badge、列表名/位置）
  - 5 按钮控制（播放模式切换、上一曲、暂停/播放、下一曲、歌单列表）
  - 音量控制（减、滑块、加、数值）
  - 本地歌单 / 在线歌单浏览 + 推送
  - 歌曲选取面板复用的 `PlayerPlaylist` 组件（传入 `customData`/`customTitle`/`customOnPlay` props）

### UI 菜单入口

| 位置 | 文件 | 作用 |
|------|------|------|
| 本地列表「更多」 | `MyList/ListMenu.tsx` | 推送整个本地列表到小爱 |
| 歌单详情 ActionBar | `SonglistDetail/ActionBar.tsx` | 推送当前在线歌单 |
| QQ音乐歌单「更多」 | `TxPlaylist/index.tsx` | 推送 QQ 自建/收藏歌单 |
| 酷狗音乐歌单「更多」 | `KgPlaylist/index.tsx` | 推送酷狗歌单 |
| 网易云歌单「更多」 | `MyPlaylist/index.tsx` | 推送网易云歌单 |

### 语音指令对照

完整指令表见 `../docs/小爱音响语音指令表.md`。

**新增指令时，必须同步更新上述文档。**

## Debugger

- `debug_tool.py`: Python script that starts Metro, proxies structured logs via WebSocket, serves `debugger.html`. Requires absolute project path on launch.
- `debugger.html`: Custom web-based debugger UI served by the Python tool.

## Dependency Update Policy

- `.ncurc.js` rejects automatic upgrades for: `@types/react`, `@types/react-native`, `react`, `react-native`, `react-native-navigation`, `@react-native/metro-config`, `@react-native/babel-preset`, `@react-native/typescript-config`, `message2call`
- Several deps are forked from lyswhut's repos (track-player, file-system, background-timer, local-media-metadata) — pin versions carefully

## Mandatory User Authorization Guardrails

- **App/device operations require explicit authorization.** Do not run ADB, app install/uninstall, app launch/stop, device control, UI automation, Logcat capture, Metro/device debugging, Gradle install tasks, or any command that interacts with a running app or connected device unless the user explicitly authorizes that exact operation in the current conversation.
- **Never overwrite or discard working code without two-step confirmation.** Do not use `git restore`, `git checkout`, `git reset`, `git clean`, or any Git/IDE/filesystem equivalent that replaces, reverts, discards, or deletes existing code. If the user requests or permits such an operation, first state the exact command, affected paths, and data-loss risk, then ask again for explicit confirmation immediately before execution. Permission is valid only after that confirmation.
- Before any authorized overwrite/revert, create a recoverable backup of every affected uncommitted file and verify the backup exists. A diff alone is not a sufficient backup when it may omit untracked files or prior working-tree states.
- Read-only source inspection, compilation that does not install or launch an app, and ordinary surgical edits are allowed unless the user restricts them separately.
