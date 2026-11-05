<p align="center"><img width="150" src="./doc/images/icon.png" alt="LX-X Music"></p>

<h1 align="center">LX-X Music 移动版</h1>

<p align="center">
  <a href="https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases"><img src="https://img.shields.io/github/v/release/WalnutBai/lx-lxwalnut-music-mobile" alt="Release"></a>
  <img src="https://img.shields.io/badge/React%20Native-0.73.11-61dafb" alt="React Native">
  <img src="https://img.shields.io/badge/Android-API%2021%2B-3ddc84" alt="Android">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License"></a>
</p>

<p align="center">基于 React Native 的多平台音乐播放器（Android）</p>

---

## 简介

LX-X Music 是 [lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 的一个深度改造分支。在保留原版「自建音源、不内置资源」的前提下，把单平台播放器扩展成多音源聚合客户端，并重做了界面、云盘、歌词与推送能力。

**本项目不提供任何音乐资源**：所有歌曲来自用户自行配置的音源接口，软件本身只负责请求、播放与管理。

## 特性

**多音源**

- 支持网易云、QQ、酷狗、酷我、咪咕、哔哩哔哩六个平台，可按平台分别指定音源插件与播放/下载音质
- 支持导入自定义音源插件，播放失败时按「降音质 → 换平台 → 换音源 → 下一首」的顺序自动重试
- 网易云、QQ 音乐支持手机端登录，解锁收藏、歌单、每日推荐、云盘等功能

**浏览与搜索**

- 首页聚合推荐歌单、榜单、新歌速递、新专辑、热门歌手与 MV 精选，可切换平台
- 搜索支持歌曲、歌手、专辑、MV、歌单等类型，含热门搜索、历史记录与关键词联想
- 歌手页、专辑页、歌单详情页支持无限加载与顶栏搜索

**播放**

- 逐字歌词、歌词翻译与罗马音，桌面歌词支持锁定与偏移
- 播放详情页多套样式，支持动态背景、液态玻璃/折射模糊、渐变背景
- 底部悬浮播放器，横屏独立布局，车机与平板按比例缩放
- 内置均衡器与音效，音频预加载、缓存与离线播放

**云盘与推送**

- WebDAV / OneDrive 支持目录浏览、扫描入库、在线播放与上传
- 小爱音箱协同播放：手机播放内容可推送至音箱，支持音量与换歌控制

**其他**

- 听歌识曲（麦克风或系统内录），支持网易云识别来源
- 主题编辑器：自定义配色、背景图、模糊与不透明度
- 听歌统计、播放历史、定时关闭、数据备份与同步

## 与上游的关系

```
lyswhut/lx-music-mobile            原版，仅网易云单平台
        └── souvenp/lx-netease-music-mobile   三方修改版，本仓库的直接上游
                    └── WalnutBai/lx-x        本仓库，多音源改造
```

- 原版仓库：[lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile)
- 直接上游：[souvenp/lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile)
- 本仓库源码（私有）：[WalnutBai/lx-x](https://github.com/WalnutBai/lx-x)
- 安装包发布：[WalnutBai/lx-lxwalnut-music-mobile/releases](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases)

两个上游项目的文档、常见问题与音源格式说明同样适用，遇到问题建议先查原版文档。

## 版本与更新

- 应用内「更新公告」来自 [`publish/changeLog.md`](./publish/changeLog.md)
- 历史更新记录见 [`CHANGELOG.md`](./CHANGELOG.md)
- 安装包与版本发布见 [Releases](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases)

## 下载与安装

从 [Releases](https://github.com/WalnutBai/lx-lxwalnut-music-mobile/releases) 下载最新的 `arm64-v8a` 或 `universal` 安装包，直接安装即可。请勿使用第三方渠道分发的安装包。

## 从源码构建

**环境要求**

| 依赖 | 版本 |
| --- | --- |
| Node.js | >= 18 |
| npm | >= 8.5.2 |
| JDK | 17 |
| Android SDK | compileSdk 35 / targetSdk 29 / minSdk 21 |
| NDK | 26.1.10909125 |

**命令**

```bash
npm install                  # 必须用 npm，postinstall 会给原生依赖打补丁
npm run dev                  # 调试构建并安装到已连接设备
npm run pack:android:debug   # 生成 debug APK（包名带 .dev 后缀，可与正式版共存）
npm run pack                 # 生成 release APK
npm run clear                # 清理 Android 构建产物
```

> `postinstall` 会执行 `scripts/apply-*.js` 系列补丁脚本（音效、edge-to-edge、滑块、文件系统等）。这些脚本与 `android/keystore.properties`、`*.keystore` 一起是构建的前提，不要删除或跳过。

**签名**

release 构建需要自行准备签名文件，并在 `android/keystore.properties` 中填写路径与口令。仓库不包含任何密钥。

## 项目结构

```
src/
  components/    通用组件
  screens/       页面（首页、播放详情、设置、主题编辑等）
  core/          播放器、音源、云盘、同步、下载等核心逻辑
  utils/         工具与各平台 SDK
  store/         全局状态
  navigation/    导航与 overlay
  plugins/       原生桥接（播放器通知、歌词、同步）
android/         Android 工程与签名配置
scripts/         构建期补丁脚本
publish/         更新公告与版本信息
docs/ doc/       设计与排查文档
```

## 文档

- [常见问题](./FAQ.md) — 播放列表机制、无法试听、桌面歌词、同步与下载等
- [开发文档](./lx-x开发文档.md) — 本项目的模块划分与改造记录
- [AGENTS.md](./AGENTS.md) — 仓库约定与开发注意事项
- [docs/](./docs) — 具体问题的分析与方案文档

## 反馈问题

提 issue 前请先确认：

1. 已查阅 [常见问题](./FAQ.md)，并尝试过最新版本
2. 搜索过已有 issue，避免重复提交
3. 附上：App 版本（设置 → 关于）、系统版本与机型、复现步骤、期望与实际表现
4. 与播放失败相关的问题，请一并附上 设置 → 日志 中的相关记录；没有日志的现象描述基本无法定位

## 使用须知

- 同步、备份等涉及数据的功能仍属实验性，**使用前请自行备份列表与设置**
- 本项目仅供学习与个人使用，不提供、不分发任何音乐资源，请勿用于商业用途
- 音源接口由第三方提供，其可用性与合法性由使用者自行判断

## 致谢

- [lyswhut/lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) — 原版项目
- [souvenp/lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile) — 本仓库的直接上游
- React Native 及其生态下的所有开源项目

## 许可

[Apache License 2.0](./LICENSE)，与上游保持一致。
