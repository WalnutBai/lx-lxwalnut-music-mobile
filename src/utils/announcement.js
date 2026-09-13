import { httpGet } from '@/utils/request'
import announcementData from '../../publish/announcement.json'
import FailureStrategy from '@/screens/Home/Views/Setting/settings/Player/FailureStrategy'

// ===== 调试开关 =====
// DEBUG_MODE = true: 调试模式，每次启动直接弹出公告（忽略ID检查）
// DEBUG_MODE = false: 正常模式，只有ID变化时才弹出公告
export const DEBUG_MODE = true

// ===== 本地测试模式 =====
// 将 TEST_MODE 设为 true：直接读取本地 publish/announcement.json（不联网，改 json 即可生效，无需改 JS）
// 将 TEST_MODE 设为 false：走远程 GitHub 数据（address 列表）
const TEST_MODE = false

// ===== 内测版公告 =====
// BETA_MODE = true: 显示内测版公告（硬编码内容，不联网）
// BETA_MODE = false: 正常流程
export const BETA_MODE = true

// ===== 内测版强制显示控制 =====
// BETA_FORCE_SHOW = true: 每次启动强制显示公告，用户可关闭但下次启动仍会弹出
// BETA_FORCE_SHOW = false: 正常关闭逻辑，用户点击关闭后下次不再显示
export const BETA_FORCE_SHOW = false

const betaAnnouncement = {
  announcementId: 'beta_260912_3',
  title: '9.12 Beta 测试版',
  content: [
    `## 9.12 Beta

### 新增

- 播放详情页支持动态背景，动态背景仅作用于播放详情页
- 新增部分BUG
- 其它

### 优化

- 优化搜索歌单时展开歌单返回位置记忆功能
- 优化 WebDAV 备份选择与更新频率功能
- 优化播放详情页歌手和专辑的排布方式
- 优化横屏模式下样式一的列表排布

### 修复

- 歌单在分辨率过大的情况下，会导致刷新距离过长，出现的无法继续加载刷新BUG`,
    `## 9.11 Beta

### 新增

- 网易手机登录
- QQ手机登录

### 优化

- 动态背景仅应用到播放详情页
- 一定程度上延长 CK 的存活周期
- WebDAV 自动同步支持按备份内容选择同步项目，并新增实时更新、每次启动更新、每天更新一次、每周更新一次四种更新频率

### 修复

- 修复插件更新导致软件初始化失败的问题
- 修复聚合页面歌单切换时，横屏和竖屏状态下界面无法保持一致的问题

---

## 26.09.05 Beta 测试版

### 新增

- 批量下载支持为各平台独立选择下载音质
- 横屏模式下显示真实平台标识与实际音质信息，并优化部分界面细节

### 优化

- 优化播放列表页面布局
- 搜索结果中的歌曲支持直接添加至临时播放列表
- 自定义主题支持调整背景不透明度与背景模糊程度

### 修复

- 修复样式一与样式二界面内容重复的问题
- 修复上一 Beta 版本中内置主题应用于全局时未启用蒙版的问题
- 修复上一 Beta 版本 Web 端界面无法播放的问题
- 修复上一 Beta 版本字体大小调节选项丢失的问题

---

## 历史更新（26.09.04）

### 新增

- 将网易云音乐、QQ 音乐与酷狗音乐整合至统一的聚合页面
- 支持为网易、QQ、酷狗平台分别选择自定义音源插件
- 支持为各音乐平台分别设置播放音质
- 支持为各音乐平台分别设置下载音质
- 新增网易云盘管理，支持浏览和管理云盘歌曲
- 补充网易云音乐平台的多项账号与内容功能
- 「我的列表」顶层搜索支持检索全部本地歌单中的歌曲
- 云盘顶层搜索支持检索当前云盘中的单曲
- 设置顶层搜索支持按名称定位具体设置项
- 小爱协同新增播放进度调整功能
- 支持将主题与动态背景应用到全局界面
- 听歌识曲新增网易云音乐识别来源
- 听歌识曲支持选择麦克风或系统内声音作为录音来源
- 支持将歌曲直接下载并上传至网易云盘

### 优化

- 哔哩哔哩搜索结果中的多 P 视频改为以歌单形式集中展示
- 歌手、专辑和 MV 搜索结果适配横屏双列布局
- 本地歌曲与 WebDAV 云盘歌曲列表适配横屏双列布局
- 设置页面适配横屏双列布局
- 优化更多菜单的内容分组与操作布局
- 优化设置页面的信息层级与分组结构
- 数据备份新增听歌统计导出支持
- 将无需用户选择的功能改为默认启用，减少冗余设置项

### 修复

- 修复网易排行榜歌曲未显示其最高可用音质的问题
- 修复关闭 WebDAV 歌单同步后仍会拉取歌单数据的问题
- 修复搜索页面热门内容无法正常显示的问题

### 移除

- 移除「我的列表」旧版 UI
- 移除侧边栏分组功能
- 移除侧边栏中的 QQ、网易、酷狗歌单独立入口，统一由聚合页面访问
- 移除侧边栏中的 QQ、网易、酷狗每日推荐独立入口，统一由平台页面访问
- 移除侧边栏中的云盘独立入口，统一由云盘聚合入口访问
- 移除「侧边栏跟随主题」独立设置，改为由全局主题统一控制
- 移除「侧边栏跟随动态背景」独立设置，改为由全局背景设置统一控制
- 移除「显示歌曲时长」设置项，改为默认启用
- 移除「显示网易 VIP 歌曲信息」设置项
- 移除「显示最高支持音质」设置项，改为默认启用
- 移除列表中的歌曲时长独立显示项
- 移除哔哩哔哩多 P 开关，多 P 内容统一按歌单展示
- 移除其他已失效或不再需要的设置项与旧实现`,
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
