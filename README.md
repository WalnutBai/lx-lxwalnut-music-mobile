<p align="center"><img width="150" src="./doc/images/icon.png" alt="LX-X Music"></p>

<h1 align="center">LX-X Music 移动版</h1>

<p align="center">
  <a href="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases"><img src="https://img.shields.io/github/v/release/WalnutBai/lx-lxwalnut-music-mobile" alt="Release"></a>
  <a href="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/actions/workflows/release.yml"><img src="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/actions/workflows/release.yml/badge.svg?branch=main-debug" alt="Build"></a>
  <img src="https://img.shields.io/badge/React%20Native-0.73.11-61dafb" alt="React Native">
  <img src="https://img.shields.io/badge/Android-API%2021%2B-3ddc84" alt="Android">
</p>

<p align="center">一个基于 React Native 开发的 Android 音乐软件</p>

本项目在 lx-music-mobile 与 lx-netease-music-mobile 的基础上继续改造，接入少量功能。

- https://github.com/lyswhut/lx-music-mobile
- https://github.com/souvenp/lx-netease-music-mobile

> [!IMPORTANT]
> - **本项目不提供、不分发任何音乐资源**，所有歌曲来自用户自行配置的音源接口，软件只负责请求、播放与管理。
> - 同步、备份等数据功能仍属实验性，升级或迁移前请自行备份列表与设置。
> - 音源接口由第三方提供，可用性与合法性由使用者自行判断，请勿用于商业用途。

## 分支特性

只列本仓库在上游之上新增或重做的部分。

1. **平台拓展**：在 LX-N 原有的基础上扩展到 QQ音乐与酷狗。
2. **插件**：插件数量上限提高到 100，支持按单平台单独选择插件，支持导出插件，插件音源测试。
3. **WebDAV**：支持 WebDAV 播放功能。
4. **小爱音箱**：支持把播放链接推送到小爱音箱进行播放。
5. **界面风格**：界面主要参照 Toskysun/MusicFree 进行优化。
6. **听歌识曲**：新增网易云与酷狗两套识曲界面。
7. **播放策略**：为播放增加播放策略。

## 仓库关系

```text
lyswhut/lx-music-mobile                  原版，仅网易云单平台
   └── souvenp/lx-netease-music-mobile   Fork，本仓库的直接上游
          └── WalnutBai/lx-lxwalnut-music-mobile   本仓库
```

- **源码、Issue、PR、安装包都在本仓库**：安装包由 Actions 手动触发构建后发布到 [Releases](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases)
- **开发分支是 `main-debug`**，功能与修复先合到这里，再进 `main`
- 两个上游的文档、常见问题与音源格式说明同样适用，通用问题建议先查原版文档

## 快速开始

### 环境要求

| 依赖 | 版本 |
| --- | --- |
| Node.js / npm | >= 18 / >= 8.5.2 |
| JDK | 21 |
| Android SDK | compileSdk 35 / targetSdk 29 / minSdk 21 |
| NDK | 26.1.10909125 |

### 安装与运行

```bash
git clone https://github.com/WalnutBai/lx-lxwalnut-music-mobile.git
cd lx-lxwalnut-music-mobile
npm install            # 必须用 npm，postinstall 会给原生依赖打补丁
npm run dev            # 调试构建并安装到已连接设备
```

`postinstall` 会执行 `scripts/apply-*.js` 系列补丁（音效、edge-to-edge、滑块、文件系统等），跳过它们构建出的包行为会异常，不要删除。

### 打包

```bash
npm run pack:android:debug   # debug APK，包名带 .dev 后缀，可与正式版共存
npm run pack                 # release APK
```

### 项目结构

```text
src/components/   通用组件        src/core/       播放器、音源、云盘、同步等核心逻辑
src/screens/      页面            src/utils/      工具与各平台 SDK
src/store/        全局状态        src/navigation/ 导航与 overlay
android/          Android 工程    scripts/        构建期补丁脚本
```

## 参与贡献

修 bug、优化交互、补繁体文案、改文档，可以直接提 PR。想加新功能或调整架构，建议先在 Issue 里说下思路，省得做完方向不对。

1. Fork 仓库，**基于 `main-debug`** 新建分支（如 `fix/kg-cookie-fallback`、`feat/xxx`）
2. 本地验证：`npm run dev`；改了原生代码再跑 `npm run pack:android:debug`
3. 自检：`npx tsc --noEmit` 错误数不得增加，`npx --yes prettier@3.3.3 --write "src/**/*.{ts,tsx,js}"` 保持风格
4. 推送分支，向 `main-debug` 发起 PR，写清解决什么问题、改了哪些文件、如何验证

> [!NOTE]
> 一个 PR 只做一件事，不夹带无关改动；提交前说明要解决的问题、涉及的文件和验证方式；界面改动附截图或录屏；不要提交密钥、构建产物与依赖目录。改动面较大的，建议先开 Issue 交流思路，避免做完方向不一致。

## 问题反馈

请走 [Issues](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/issues)，附上 App 版本（设置 → 关于）、机型与系统版本、复现步骤、期望与实际表现。播放失败相关问题请一并附上 设置 → 日志 的记录，没有日志基本无法定位。

## 文档

- [常见问题](./FAQ.md) — 播放列表机制、无法试听、桌面歌词、同步与下载
- [CHANGELOG.md](./CHANGELOG.md) — 历史更新记录
- [原版文档](https://lyswhut.github.io/lx-music-doc/mobile/) — 音源格式、脚本接口等通用说明

## 贡献者与致谢

本项目全部代码已开源，欢迎任何人参与。对功能有新的想法、发现界面细节不顺、或者音源适配有问题，都可以在 [Issues](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/issues) 提出，也可以直接提交 [PR](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/pulls)，流程见上文「参与贡献」。

感谢所有提交过 PR 与反馈问题的朋友，完整名单见 [Contributors](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/graphs/contributors)。

本项目的完整来源链路：

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 原版，仅网易云
- [souvenp/lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile) 本仓库的直接上游
- [Toskysun/MusicFree](https://github.com/Toskysun/MusicFree) 界面与交互参考，识曲界面、迷你歌词、播放页背景都借鉴自这里
- [hanxi/xiaomusic](https://github.com/hanxi/xiaomusic) 小爱音箱协同
- [l-1124/QQMusicApi](https://github.com/l-1124/QQMusicApi) QQ音乐接口
- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 酷狗接口

另外感谢 React Native 及其生态下的所有开源项目。

## License

[Apache License 2.0](./LICENSE)，与上游保持一致。
