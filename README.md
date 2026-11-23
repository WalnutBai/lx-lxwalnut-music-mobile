<p align="center"><img width="150" src="./doc/images/icon.png" alt="LX-X Music"></p>

<h1 align="center">LX-X Music 移动版</h1>

<p align="center">
  <a href="https://github.com/WalnutBai/lx-x/releases"><img src="https://img.shields.io/github/v/release/WalnutBai/lx-x" alt="Release"></a>
  <a href="https://github.com/WalnutBai/lx-x/actions/workflows/release.yml"><img src="https://github.com/WalnutBai/lx-x/workflows/Build/badge.svg" alt="Build"></a>
  <img src="https://img.shields.io/badge/React%20Native-0.73.11-61dafb" alt="React Native">
  <img src="https://img.shields.io/badge/Android-API%2021%2B-3ddc84" alt="Android">
</p>

<p align="center">一个基于 React Native 开发的 Android 音乐软件</p>

本项目在 lx-music-mobile 与 lx-netease-music-mobile 的基础上继续改造，接入多音源，重做了界面与主题系统，并补充云盘、推送、统计等模块。

- https://github.com/lyswhut/lx-music-mobile
- https://github.com/souvenp/lx-netease-music-mobile

> [!IMPORTANT]
> - **本项目不提供、不分发任何音乐资源**，所有歌曲来自用户自行配置的音源接口，软件只负责请求、播放与管理。
> - 同步、备份等数据功能仍属实验性，升级或迁移前请自行备份列表与设置。
> - 音源接口由第三方提供，可用性与合法性由使用者自行判断，请勿用于商业用途。

## 分支特性

只列本仓库在上游之上新增或重做的部分。

1. **多平台音源**。在上游单平台的基础上，扩展支持 QQ音乐、酷狗、酷我、咪咕与哔哩哔哩。各平台可独立指定音源插件，并分别设置播放音质与下载音质。哔哩哔哩多 P 视频以歌单形式呈现。
2. **听歌识曲**。新增网易云与酷狗两套识曲界面，支持麦克风采集与系统内录两种方式，识别结果可直接进入播放。界面设计与交互参考 Toskysun/MusicFree。
3. **主题与播放策略**。主题系统独立为可编辑引擎，支持配色、自定义背景图、动态背景与模糊调节。播放异常采用分级重试机制，默认顺序为降音质、换平台、跳下一首、换音源，连续失败五首自动暂停并提示。
4. **数据统计**。新增听歌统计页面，按时间与平台汇总。下载管理、音源测试与插件管理由设置页独立为单独入口。
5. **硬件协同**。支持小爱音箱协同遥控，可推送歌单、切换曲目、调节音量，并响应语音指令。
6. **音源测试与插件管理**。音源测试支持歌名匹配与 ID 匹配，可按音质分档筛选，并记录耗时与历史。插件支持排序、分享、导出与卸载。

## 仓库关系

```text
lyswhut/lx-music-mobile                  原版，仅网易云单平台
   └── souvenp/lx-netease-music-mobile   三方修改版，本仓库的直接上游
          └── WalnutBai/lx-x             本仓库，多音源改造

WalnutBai/lx-lxwalnut-music-mobile       早期单平台版本，仅保留历史安装包
```

- **源码、Issue、PR、安装包都在本仓库**：`main` 分支推送后由 Actions 自动构建并发布到 [Releases](https://github.com/WalnutBai/lx-x/releases)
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
git clone https://github.com/WalnutBai/lx-x.git
cd lx-x
npm install            # 必须用 npm，postinstall 会给原生依赖打补丁
npm run dev            # 调试构建并安装到已连接设备
```

`postinstall` 会执行 `scripts/apply-*.js` 系列补丁（音效、edge-to-edge、滑块、文件系统等），跳过它们构建出的包行为会异常，不要删除。

### 打包

```bash
npm run pack:android:debug   # debug APK，包名带 .dev 后缀，可与正式版共存
npm run pack                 # release APK
```

release 构建需要自备签名文件并填写 `android/keystore.properties`，仓库不包含任何密钥。

### 项目结构

```text
src/components/   通用组件        src/core/       播放器、音源、云盘、同步等核心逻辑
src/screens/      页面            src/utils/      工具与各平台 SDK
src/store/        全局状态        src/navigation/ 导航与 overlay
android/          Android 工程    scripts/        构建期补丁脚本
```

## 参与贡献

修 bug、优化交互、补繁体文案、改文档都可以直接提 PR，不必事先征求许可。

1. Fork 仓库，**基于 `main-debug`** 新建分支（如 `fix/kg-cookie-fallback`、`feat/xxx`）
2. 本地验证：`npm run dev`；改了原生代码再跑 `npm run pack:android:debug`
3. 自检：`npx tsc --noEmit` 错误数不得增加，`npx --yes prettier@3.3.3 --write "src/**/*.{ts,tsx,js}"` 保持风格
4. 推送分支，向 `main-debug` 发起 PR，写清解决什么问题、改了哪些文件、如何验证

> [!NOTE]
> 一个 PR 只做一件事，不顺带重构无关代码；注释默认不写，确有必要只写英文；不要提交 `android/keystore.properties`、`*.jks`、`node_modules/`、构建产物与任何密钥、Cookie、账号凭证；界面改动请附截图或录屏。改动面较大的先开 Issue 说明思路。

## 问题反馈

请走 [Issues](https://github.com/WalnutBai/lx-x/issues)，附上 App 版本（设置 → 关于）、机型与系统版本、复现步骤、期望与实际表现。播放失败相关问题请一并附上 设置 → 日志 的记录，没有日志基本无法定位。

## 文档

- [常见问题](./FAQ.md) — 播放列表机制、无法试听、桌面歌词、同步与下载
- [CHANGELOG.md](./CHANGELOG.md) — 历史更新记录
- [原版文档](https://lyswhut.github.io/lx-music-doc/mobile/) — 音源格式、脚本接口等通用说明

## 贡献者与致谢

感谢所有提交过 PR 与反馈问题的朋友，完整名单见 [Contributors](https://github.com/WalnutBai/lx-x/graphs/contributors)。

本项目的完整来源链路：

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 原版，仅网易云
- [souvenp/lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile) 本仓库的直接上游
- [Toskysun/MusicFree](https://github.com/Toskysun/MusicFree) 界面与交互参考，识曲界面、迷你歌词、播放页背景都借鉴自这里
- [hanxi/xiaomusic](https://github.com/hanxi/xiaomusic) 小爱音箱协同
- [l-1124/QQMusicApi](https://github.com/l-1124/QQMusicApi) QQ音乐接口
- [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 酷狗接口
- [NeteaseCloudMusicApiEnhanced/api-enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced) 网易云接口

另外感谢 React Native 及其生态下的所有开源项目。

## License

[Apache License 2.0](./LICENSE)，与上游保持一致。
