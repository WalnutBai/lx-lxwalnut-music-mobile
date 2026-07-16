# AGENTS.md — LX-X Music Mobile

## Environment

- **Node**: v18 (`.nvmrc`), npm >= 8.5.2
- **Java**: 21 (CI uses Microsoft dist; locally `org.gradle.java.home` in `android/gradle.properties` points to `C:\Users\WalnutBai\.jdks\temurin-21`)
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

- **Prettier**: single quotes, no semicolons, trailing comma es5, printWidth 100
- **Editorconfig**: 2-space indent, LF, UTF-8, trim trailing whitespace, final newline
- **Path alias**: `@/` maps to `src/` (Babel + tsconfig)
- **Platform files**: `.android.ts` / `.ios.ts` / `.android.tsx` / `.ios.tsx` extensions resolved by babel-plugin-module-resolver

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

## Debugger

- `debug_tool.py`: Python script that starts Metro, proxies structured logs via WebSocket, serves `debugger.html`. Requires absolute project path on launch.
- `debugger.html`: Custom web-based debugger UI served by the Python tool.

## Dependency Update Policy

- `.ncurc.js` rejects automatic upgrades for: `@types/react`, `@types/react-native`, `react`, `react-native`, `react-native-navigation`, `@react-native/metro-config`, `@react-native/babel-preset`, `@react-native/typescript-config`, `message2call`
- Several deps are forked from lyswhut's repos (track-player, file-system, background-timer, local-media-metadata) — pin versions carefully
