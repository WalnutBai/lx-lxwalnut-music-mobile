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

LX-X Music 是 [lx-music-mobile](https://github.com/lyswhut/lx-music-mobile) 的一个深度改造分支，直接基于三方修改版 [lx-netease-music-mobile](https://github.com/souvenp/lx-netease-music-mobile) 继续开发。上游已经完成多音源接入、播放内核、歌词与云盘同步等基础能力，本项目在此之上重做界面与主题系统，并补充了云盘、推送、统计等模块。

**本项目不提供任何音乐资源**：所有歌曲来自用户自行配置的音源接口，软件本身只负责请求、播放与管理。

## 特性

> 音源接入、播放内核、歌词、下载、同步等基础能力来自上游。这里只列本仓库在上游之上新增或重做的部分。

**音源**

- 新增哔哩哔哩音源，多 P 视频按歌单形式展示
- 可按平台分别指定音源插件、播放音质与下载音质
- 在线歌单、在线云盘、每日推荐收拢为聚合页面，按平台切换
- 音源测试独立成页：歌名匹配 / ID 匹配、分档筛选、耗时与历史记录
- 插件管理独立成页：卡片列表、拖动排序、分享、导出与卸载

**界面**

- 首页、榜单、我的、搜索、侧栏与设置页整体重做，首页推荐内容可按平台切换
- 播放详情页多套样式，横屏与竖屏的样式分别保存
- 液态玻璃与折射模糊：底部播放器、播放详情页可调折射效果、强度、底色浓度、阴影
- 平板与车机下图标、间距、字体等比缩放

**主题**

- 独立主题引擎与主题编辑器：配色、自定义背景图、动态背景、模糊与不透明度
- 页面背景、弹窗、侧栏、底部播放器统一跟随全局主题

**播放**

- 基于 WebView 的可视化播放器，承载播放详情页的动态背景
- 均衡器与音效设置
- 播放失败策略：降音质 → 换平台 → 换音源 → 下一首；连续失败 5 首暂停并提示

**云盘与推送**

- WebDAV 在线音乐库：目录扫描、标签与歌词匹配、多文件夹歌单
- OneDrive / WebDAV 页面补充目录浏览、扫描、标签读取与多选
- 小爱音箱协同：用手机遥控音箱播放，可调音量与换歌速度

**数据**

- 听歌统计独立成页
- 下载管理、插件管理、主题管理拆为独立页面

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
doc/             图标等静态资源
```

## 文档

- [常见问题](./FAQ.md) — 播放列表机制、无法试听、桌面歌词、同步与下载等
- [CHANGELOG.md](./CHANGELOG.md) — 历史更新记录
- [原版文档](https://lyswhut.github.io/lx-music-doc/mobile/) — 音源格式、脚本接口等通用说明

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
