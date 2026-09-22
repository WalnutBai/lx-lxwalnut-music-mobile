import { httpGet } from '@/utils/request'
import announcementData from '../../publish/announcement.json'
import FailureStrategy from '@/screens/Home/Views/Setting/settings/Player/FailureStrategy'

// ===== 调试开关 =====
// DEBUG_MODE = true: 调试模式，每次启动直接弹出公告（忽略ID检查）
// DEBUG_MODE = false: 正常模式，只有ID变化时才弹出公告
export const DEBUG_MODE = false

// ===== 本地测试模式 =====
// 将 TEST_MODE 设为 true：直接读取本地 publish/announcement.json（不联网，改 json 即可生效，无需改 JS）
// 将 TEST_MODE 设为 false：走远程 GitHub 数据（address 列表）
const TEST_MODE = false

// ===== 内测版公告 =====
// BETA_MODE = true: 显示内测版公告（硬编码内容，不联网）
// BETA_MODE = false: 正常流程
export const BETA_MODE = false

// ===== 内测版强制显示控制 =====
// BETA_FORCE_SHOW = true: 每次启动强制显示公告，用户可关闭但下次启动仍会弹出
// BETA_FORCE_SHOW = false: 正常关闭逻辑，用户点击关闭后下次不再显示
export const BETA_FORCE_SHOW = false

const betaAnnouncement = {
  announcementId: 'beta_260920_1',
  title: '9.20 Beta 测试版',
  content: [
    `## 9.20 Beta

### 新增

- 主题支持开启模糊渐变

### 优化

- 优化部分界面下文字显示不清晰的问题
- 优化部分设备播放详情页迷你歌词文字截断的问题

### 修复

- 修复启动时状态栏高度无法保持的问题
- 修复启动时侧边栏背景超出边界的问题`,
    `## 历史日志

## 9.19 Beta

### 优化

- 优化部分界面下文字显示不清晰的问题

### 修复

- 修复暂停时拖动进度条会意外触发播放的问题
- 修复全局背景透明度无法调节的问题
- 修复部分设备初始化时失败的问题

## 9.17 Beta

### 优化

- 布局微调
- 初始设置微调

### 修复

- 修复右侧导航栏全局阴影显示异常的问题
- 修复导航键方式下界面适配的问题

## 9.15 Beta

### 新增

- 播放详情页新旧界面横竖屏样式设置独立管理，横屏与竖屏样式可分别保存
- 底部播放器改悬浮
- 播放详情页新增渐变背景样式
- 网易云、QQ、酷狗播放详情页左侧支持添加更多自定义界面

### 优化

- 播放失败策略补充完善

### 修复

- 修复启动时序问题导致部分插件启动后无法正常播放的问题
- 修复部分列表无法展开的问题
- 修复侧边栏无法展开的问题
- 修复部分界面滑动到一定距离后无法触发继续加载的问题

## 9.12 Beta

### 新增

- 播放详情页支持动态背景，动态背景仅作用于播放详情页

### 优化

- 优化搜索歌单时展开歌单返回位置记忆功能
- 优化 WebDAV 备份选择与更新频率功能
- 优化播放详情页歌手和专辑的排布方式
- 优化横屏模式下样式一的列表排布

### 修复

- 修复歌单在分辨率过大的情况下刷新距离过长导致无法继续加载的问题

## 9.11 Beta

### 新增

- 网易手机登录
- QQ 手机登录

### 优化

- 动态背景仅应用到播放详情页
- 一定程度上延长 CK 的存活周期
- WebDAV 自动同步支持按备份内容选择同步项目，并新增实时更新、每次启动更新、每天更新一次、每周更新一次四种更新频率

### 修复

- 修复插件更新导致软件初始化失败的问题
- 修复聚合页面歌单切换时横屏和竖屏状态下界面无法保持一致的问题
`,
  ],
  buttons: [
    {
      text: '上一页',
      enabled: true,
      url: '',
      action: 'prevPage',
    },
    {
      text: '下一页',
      enabled: true,
      url: '',
      action: 'nextPage',
    },
    {
      text: '关闭',
      enabled: true,
      url: '',
      action: 'close',
    },
  ],
}

// ===== 测试模式结束 =====

const address = [
  [
    'https://github.dpik.top/https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/announcement.json',
    'direct',
  ],
  [
    'https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/announcement.json',
    'direct',
  ],
  [
    'https://cdn.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json',
    'direct',
  ],
  [
    'https://fastly.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json',
    'direct',
  ],
  [
    'https://gcore.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json',
    'direct',
  ],
]

const request = async (url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(
      url,
      {
        timeout: 10000,
      },
      (err, resp, body) => {
        if (err || resp.statusCode != 200) {
          ++retryNum >= 3
            ? reject(err || new Error(resp.statusMessage || resp.statusCode))
            : request(url, retryNum).then(resolve).catch(reject)
        } else resolve(body)
      }
    )
  })
}

const getDirectInfo = async (url) => {
  return request(url).then((info) => {
    if (!info || !info.announcementId) throw new Error('Invalid announcement data')
    return info
  })
}

export const getAnnouncementInfo = async (index = 0) => {
  // 内测版模式：直接返回硬编码的内测公告
  if (BETA_MODE) {
    console.log('[Announcement] Running in BETA MODE (内测版公告)')
    console.log('[Announcement] BETA_FORCE_SHOW:', BETA_FORCE_SHOW)
    return { ...betaAnnouncement }
  }

  // 本地测试模式：直接读取本地 publish/announcement.json（不联网）
  // 每次调用都返回新对象，确保 ID 变化能被检测到
  if (TEST_MODE) {
    console.log(
      '[Announcement] Running in TEST MODE (本地 json), ID:',
      announcementData.announcementId
    )
    return { ...announcementData }
  }

  const [url, source] = address[index]
  console.log('[Announcement] 尝试节点:', index + 1, url)
  let promise

  switch (source) {
    case 'direct':
      promise = getDirectInfo(url)
      break
    default:
      promise = getDirectInfo(url)
  }

  return promise
    .then((info) => {
      console.log('[Announcement] 成功节点:', index + 1, url)
      return info
    })
    .catch(async (err) => {
      console.log('[Announcement] 节点失败:', index + 1, '| 原因:', err.message || err)
      console.log('[Announcement] 完整错误:', JSON.stringify(err, null, 2))
      index++
      if (index >= address.length) throw err
      return getAnnouncementInfo(index)
    })
}
