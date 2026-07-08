# 公告功能使用文档

## 功能概述

公告功能允许开发者通过远程 JSON 配置，在 App 内弹出公告窗口。支持 Markdown 渲染、多页内容、本地图片、视频、代码块、可点击链接等。

## 核心特性

| 特性 | 说明 |
|------|------|
| Markdown 渲染 | 支持标题、粗体、斜体、列表、引用、分割线 |
| 图片支持 | `![alt](url)` 插入远程图片或 `local://文件名` 插入本地图片 |
| 视频支持 | `[video](url)` 插入视频播放器 |
| 代码块 | ` ``` ` 包裹代码，支持一键复制 |
| 可点击链接 | `[text](url)` 点击跳转浏览器 |
| 彩色字体 | `<color=#FF0000>红色文字</color>` |
| 多页内容 | `content` 支持数组，每页独立内容 |
| 每页独立图片 | `image` 支持数组，每页可设置不同图片 |
| 单页多图 | `image` 支持嵌套数组，单页可显示多张图片 |
| 翻页按钮 | 按钮支持 `action` 字段控制上一页/下一页 |
| 页码指示器 | 多页时自动显示 "当前页 / 总页数" |
| 按钮系统 | 最多 3 个自定义按钮 |
| ID 检测更新 | 服务器 ID 变化时自动弹出 |
| 调试模式 | 开发时可跳过 ID 检查直接弹出 |

## 目录结构

```
src/
├── store/
│   └── announcement/
│       ├── state.ts          # 公告状态定义
│       ├── action.ts         # 状态操作方法
│       └── hook.ts           # React Hook
├── core/
│   └── announcement.ts       # 核心逻辑（检查/显示/关闭）
├── utils/
│   └── announcement.js       # 网络请求 + 调试开关
├── navigation/
│   ├── screenNames.ts        # 屏幕名称定义
│   ├── registerScreens.tsx   # 组件注册
│   ├── utils.ts              # showAnnouncementModal
│   └── components/
│       └── AnnouncementModal.tsx  # 公告弹窗 UI
├── resources/
│   └── images/
│       └── announcement/     # 本地图片存放目录
│           ├── index.ts      # 图片映射（require 注册）
│           └── *.png/jpg     # 图片文件
└── config/
    └── constant.ts           # 存储键定义

publish/
└── announcement.json         # 公告数据源（GitHub 托管）
```

## 文件说明

### `src/utils/announcement.js`

**调试开关配置**

```javascript
// 调试模式：true = 每次启动都弹出，false = 正常模式
export const DEBUG_MODE = true

// 测试模式：true = 使用本地数据，false = 使用远程数据
const TEST_MODE = true
```

**切换模式**

| 场景 | DEBUG_MODE | TEST_MODE |
|------|------------|-----------|
| 开发调试 | `true` | `true` |
| 测试远程数据 | `false` | `false` |
| 正式发布 | `false` | `false` |

### `src/core/announcement.ts`

**导出函数**

```javascript
// 检查公告（App 启动时自动调用）
checkAnnouncement(silent?: boolean)

// 手动显示弹窗
showModal()

// 关闭弹窗
hideModal(componentId)

// 关闭并记录已读
dismissAnnouncement()

// 测试用：清除本地 ID
resetAnnouncementForTest()

// 测试用：强制显示
forceShowAnnouncement()

// 测试用：重新检查
recheckAnnouncement()
```

### `publish/announcement.json`

**JSON 格式（单页）**

```json
{
  "announcementId": "v1.0.0",
  "title": "公告标题",
  "content": "Markdown 内容",
  "image": "图片 URL（可选）",
  "buttons": [
    {
      "text": "按钮文字",
      "enabled": true,
      "url": "https://example.com"
    }
  ]
}
```

**JSON 格式（多页）**

```json
{
  "announcementId": "v1.0.0",
  "title": "公告标题",
  "content": [
    "第一页 Markdown",
    "第二页 Markdown"
  ],
  "image": [
    "第一页图片 URL",
    "第二页图片 URL"
  ],
  "buttons": [
    { "text": "上一页", "enabled": true, "url": "", "action": "prevPage" },
    { "text": "下一页", "enabled": true, "url": "", "action": "nextPage" },
    { "text": "关闭", "enabled": true, "url": "", "action": "close" }
  ]
}
```

## 多页功能

### content 格式

`content` 支持两种格式：

| 格式 | 说明 |
|------|------|
| `string` | 单页公告，向后兼容 |
| `string[]` | 多页公告，每个元素为一页内容 |

**示例：两页公告**

```json
{
  "content": [
    "## 第一页\n\n这是第一页的内容。",
    "## 第二页\n\n这是第二页的内容。"
  ]
}
```

### 翻页按钮

按钮通过 `action` 字段控制翻页：

| action 值 | 说明 | 禁用条件 |
|-----------|------|----------|
| `prevPage` | 上一页 | 当前是第一页时禁用 |
| `nextPage` | 下一页 | 当前是最后一页时禁用 |
| `close` | 关闭弹窗 | 无 |
| 无 action | 默认行为（打开链接或关闭） | 无 |

**示例：翻页按钮配置**

```json
{
  "buttons": [
    { "text": "上一页", "enabled": true, "url": "", "action": "prevPage" },
    { "text": "下一页", "enabled": true, "url": "", "action": "nextPage" },
    { "text": "关闭", "enabled": true, "url": "", "action": "close" }
  ]
}
```

### 页码指示器

多页公告时自动显示页码，格式为 `当前页 / 总页数`。

## 本地图片

### 存放位置

本地图片存放在 `src/resources/images/announcement/` 目录。

### 注册映射

添加图片后需在 `src/resources/images/announcement/index.ts` 中注册：

```typescript
const announcementImages: Record<string, ReturnType<typeof require>> = {
  'screenshot1.png': require('./screenshot1.png'),
  'screenshot2.png': require('./screenshot2.png'),
  'banner.jpg': require('./banner.jpg'),
}

export default announcementImages
```

### 使用方式

在 `content` 或 `image` 中使用 `local://文件名` 前缀：

```json
{
  "content": "## 更新\n\n![截图](local://screenshot1.png)",
  "image": "local://banner.jpg"
}
```

### image 格式

`image` 字段支持三种格式：

| 格式 | 说明 |
|------|------|
| `string` | 单页单图 |
| `string[]` | 多页，每页一张图 |
| `(string \| string[])[]` | 多页，每页可有多张图 |

**示例：每页单图**

```json
{
  "image": [
    "local://page1.jpg",
    "local://page2.png"
  ]
}
```

**示例：第一页多图**

```json
{
  "image": [
    ["local://banner1.jpg", "local://banner2.png"],
    "local://page2.png"
  ]
}
```

**示例：每页多图**

```json
{
  "image": [
    ["local://page1-a.jpg", "local://page1-b.png"],
    ["local://page2-a.jpg", "local://page2-b.png"]
  ]
}
```

**示例：某页无图**

```json
{
  "image": [
    "local://page1.jpg",
    ""
  ]
}
```

## Markdown 语法

### 基础语法

| 语法 | 效果 | 示例 |
|------|------|------|
| `# 标题` | 一级标题 | `# 欢迎使用` |
| `## 标题` | 二级标题 | `## 更新内容` |
| `### 标题` | 三级标题 | `### 新增功能` |
| `**粗体**` | 粗体 | `**重要**` |
| `*斜体*` | 斜体 | `*强调*` |
| `` `代码` `` | 行内代码 | `` `npm install` `` |
| `- 列表` | 无序列表 | `- 功能1` |
| `1. 列表` | 有序列表 | `1. 步骤一` |
| `> 引用` | 引用块 | `> 注意事项` |
| `---` | 分割线 | `---` |

### 扩展语法

| 语法 | 效果 | 示例 |
|------|------|------|
| `[text](url)` | 可点击链接 | `[GitHub](https://github.com)` |
| `![alt](url)` | 插入图片 | `![Logo](https://example.com/logo.png)` |
| `![alt](local://file)` | 插入本地图片 | `![截图](local://screenshot.png)` |
| `[video](url)` | 插入视频 | `[video](https://example.com/video.mp4)` |
| `<color=#FF0000>text</color>` | 彩色字体 | `<color=#FF0000>红色</color>` |
| ` ``` code ``` ` | 代码块（可复制） | 见下方示例 |

### 代码块示例

````markdown
```javascript
const greeting = "Hello!";
console.log(greeting);
```
````

### 完整示例

```markdown
## 更新公告

### 新增功能

- 支持 **Markdown** 渲染
- 支持 `行内代码`
- 支持 <color=#FF0000>彩色文字</color>

### 图片展示

![远程图片](https://example.com/image.png)

![本地图片](local://screenshot.png)

### 视频演示

[video](https://example.com/demo.mp4)

### 代码示例

```javascript
console.log("Hello, LX Music!");
```

### 相关链接

访问 [GitHub 仓库](https://github.com/WalnutBai/lx-lxwalnut-music-mobile) 获取更多信息。

---
```

## 按钮配置

### 按钮格式

```json
{
  "text": "按钮文字",
  "enabled": true,
  "url": "https://example.com",
  "action": "close"
}
```

### action 字段

| action 值 | 说明 |
|-----------|------|
| 无 / `close` | 默认行为：有链接打开链接，无链接关闭弹窗 |
| `nextPage` | 切换到下一页（最后一页时禁用） |
| `prevPage` | 切换到上一页（第一页时禁用） |

### 按钮行为

| url 值 | enabled | action | 点击行为 |
|--------|---------|--------|----------|
| 有链接 | `true` | 无 | 打开链接 + 关闭弹窗 |
| 空字符串 | `true` | 无 | 直接关闭弹窗 |
| 任意值 | `true` | `nextPage` | 切换到下一页 |
| 任意值 | `true` | `prevPage` | 切换到上一页 |
| 任意值 | `false` | 任意 | 按钮不显示 |

### 按钮数量

- 最多 3 个按钮
- `enabled: false` 的按钮会隐藏
- 剩余按钮自动横向排列

### 多页公告按钮示例

```json
{
  "buttons": [
    {
      "text": "上一页",
      "enabled": true,
      "url": "",
      "action": "prevPage"
    },
    {
      "text": "下一页",
      "enabled": true,
      "url": "",
      "action": "nextPage"
    },
    {
      "text": "关闭",
      "enabled": true,
      "url": "",
      "action": "close"
    }
  ]
}
```

## ID 更新机制

### 工作原理

1. App 启动时从 GitHub 获取 `announcement.json`
2. 比较本地 `announcementId` 与服务器 `announcementId`
3. 不一致则弹出公告
4. 用户关闭后保存新的 `announcementId`

### 特殊 ID 值

| announcementId | 行为 |
|----------------|------|
| 有效字符串（如 `"v1.0.0"`） | 正常工作 |
| `false` 或 `"false"` | 完全禁用公告 |
| `null` / `undefined` / `""` | 完全禁用公告 |

### 禁用公告

```json
{
  "announcementId": false
}
```

## 调试方法

### 调试控制台命令

```javascript
// 清除本地 ID（下次启动会重新弹出）
import { resetAnnouncementForTest } from '@/core/announcement'
resetAnnouncementForTest()

// 强制重新检查
import { recheckAnnouncement } from '@/core/announcement'
recheckAnnouncement()

// 强制显示（跳过所有检查）
import { forceShowAnnouncement } from '@/core/announcement'
forceShowAnnouncement()
```

### 查看日志

Metro 控制台搜索 `[Announcement]`：

```
[Announcement] Running in TEST MODE, ID: v1.0.0
[Announcement] Starting check, DEBUG_MODE: true
[Announcement] Got info: v1.0.0
[Announcement] DEBUG MODE: Force showing modal
[Announcement] showModal called, current state: false
```

## 发布流程

1. 编辑 `publish/announcement.json`
2. 更新 `announcementId`（如 `"v1.0.1"`）
3. 提交到 GitHub
4. App 启动时自动检测更新

## 完整示例

### 示例 1：单页公告

```json
{
  "announcementId": "v1.0.0",
  "title": "更新公告",
  "content": "## 新功能\n\n- 支持 Markdown 渲染\n- 支持图片和视频",
  "image": "https://example.com/banner.png",
  "buttons": [
    { "text": "关闭", "enabled": true, "url": "" }
  ]
}
```

### 示例 2：多页公告

```json
{
  "announcementId": "v1.0.1",
  "title": "版本更新",
  "content": [
    "## 优化\n\n1. 重构音源测试功能\n2. 新增详细信息展示",
    "## 新增\n\n1. 播放界面展示音源平台\n2. 播放界面展示播放音质"
  ],
  "image": [
    "local://page1.jpg",
    "local://page2.png"
  ],
  "buttons": [
    { "text": "上一页", "enabled": true, "url": "", "action": "prevPage" },
    { "text": "下一页", "enabled": true, "url": "", "action": "nextPage" },
    { "text": "关闭", "enabled": true, "url": "", "action": "close" }
  ]
}
```

### 示例 3：第一页多图

```json
{
  "announcementId": "v1.0.2",
  "title": "功能展示",
  "content": [
    "## 音源测试\n\n重构后准确率提升至 90% 以上。",
    "## 播放器\n\n新增音源平台和音质展示。"
  ],
  "image": [
    ["local://before.png", "local://after.png"],
    "local://player.png"
  ],
  "buttons": [
    { "text": "上一页", "enabled": true, "url": "", "action": "prevPage" },
    { "text": "下一页", "enabled": true, "url": "", "action": "nextPage" },
    { "text": "关闭", "enabled": true, "url": "", "action": "close" }
  ]
}
```

## 常见问题

### Q: 公告没有弹出？

1. 检查 `DEBUG_MODE` 是否为 `true`
2. 检查 `announcementId` 是否为 `false`
3. 执行 `resetAnnouncementForTest()` 清除本地 ID
4. 查看 Metro 控制台日志

### Q: 本地图片不显示？

1. 检查图片是否放在 `src/resources/images/announcement/` 目录
2. 检查 `index.ts` 中是否注册了该图片的 `require()` 映射
3. 确认使用 `local://文件名` 格式（如 `local://screenshot.png`）
4. 检查文件名是否与注册的 key 完全一致

### Q: 视频关闭后还在播放？

这是已知问题，已通过以下方式修复：
- 点击任何按钮都会先卸载视频
- 组件卸载时调用 `seek(0)` 重置视频

### Q: 如何测试远程数据？

1. 设置 `TEST_MODE = false`
2. 确保网络可访问 GitHub
3. 重启 App

### Q: 如何完全禁用公告？

在 `announcement.json` 中设置：
```json
{
  "announcementId": false
}
```

### Q: content 字符串和数组可以混用吗？

可以。`content` 支持 `string | string[]`：
- 字符串：单页公告
- 数组：多页公告

同样 `image` 也支持灵活的格式，详见"image 格式"章节。
