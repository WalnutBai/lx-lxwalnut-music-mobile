# Android Folia 歌词构建

在 Node 24 环境分别准备 LX 依赖和 Folia 依赖。在专用于构建的 Folia 检出中执行以下命令，构建脚本会写入 `lx-folia` 入口目录。

```sh
git clone https://github.com/Folia-CE/folia-sonnet.git
cd folia-sonnet
git checkout --detach fe2f2a86a1ffba669f3964555550beacb9bb0140
npm ci --ignore-scripts
```

在 LX 仓库根目录构建资源。最后一个参数为上一步的 Folia 目录。

```sh
node scripts/folia-renderer/build.mjs ../folia-sonnet
```

产物写入 `.tmp/folia-assets/folia`，Android Gradle 会把它合入 APK 资源。用项目现有的 Android 构建方式生成 APK。安装后在播放页设置的「歌词样式」可选择 19 种 Folia 样式或 LX 默认歌词。Folia 的静止和无歌词模式未加入菜单。常规构建若未生成离线资源，播放页使用默认歌词。

GitHub 发布工作流会在打包前生成离线资源，并在 `FOLIA-SOURCE.txt` 记录 Folia 上游与本次 LX 构建的源码提交。手动构建对外分发的包时，将 `FOLIA_LX_SOURCE_URL` 设为可公开获取的对应 LX 源码地址。

选择「随机」时，默认从全部 19 种 Folia 样式中抽取，每次切换到另一首歌时重新抽取。有多个候选时会避开上一首的样式。可以直接勾选候选、全选或查看当前样式，候选会保存在设置中。选择固定样式会关闭随机。

Folia 原版主体按固定提交和 npm 锁文件构建。文字 PV 子页的字体加载改用随包 Inter，原版 JIZURA 引擎仍来自同一 Folia 提交。Inter 来自 `rsms/inter` 的 `v4.1`，提交 `e3a3d4c57d5ecc01453a575621882a384c1995a3`，OFL 文本随包。雾笺的笔顺资源由 Folia 原构建插件生成，构建输出同时保留该插件附带的授权说明。对外分发前需要完成 Folia 代码、直接依赖、字体和场景素材的许可清点及对应源码交付。 [Folia 许可证](https://github.com/Folia-CE/folia-sonnet/blob/fe2f2a86a1ffba669f3964555550beacb9bb0140/LICENSE) · [Inter 许可证](https://github.com/rsms/inter/blob/v4.1/LICENSE.txt)

播放桥接使用 LX 现有的播放器状态和歌词字段。当前阶段可读到歌词行和逐字时序，音频频段沿用 Folia 在无信号时的行为。验证花火等节奏响应需要接入真实 Android 播放数据。
