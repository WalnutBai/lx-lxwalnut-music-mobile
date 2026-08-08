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
  announcementId: 'beta_260806_1',
  title: '🧪 26.08.06 Beta 测试版',
  content: [
    "## 更新内容\n\n- **听歌统计**：播放历史页面改为听歌统计，展示更直观的听歌数据\n- **主题暗色修复**：修复主题暗色蒙版丢失的 bug\n- **本地音乐增强**：本地歌曲新增音质显示、元数据编辑、文件信息查看功能",
    "## 26.08.05 Beta\n\n- **本地播放**：新增本地音乐播放功能，支持本地音乐库扫描与播放\n- **主题双模式**：自定义主题支持亮色、暗色分别配置，背景图适配竖屏与横屏\n- **侧边栏主题同步**：自定义主题可将其背景图与字体色应用至侧边栏，并支持独立开关控制\n- **单曲循环修复**：修复单曲循环状态下无法切换上一首、下一首的问题\n- **主题图片清理**：删除主题时自动清理不再被引用的背景图片，避免占用存储空间\n- **音源批量导入**：支持一次选择多个音源文件批量导入，快速配置自定义音源\n\n## 26.08.03 — 新增主题\n\n本次更新新增主题编辑、导入、导出与自定义功能，打造个性化应用体验，并新增 4×2 桌面小部件。\n\n### 功能列表\n\n- **主题编辑**：支持编辑主题样式与配色，打造专属视觉\n- **主题导入**：支持导入主题配置，快速应用他人分享的主题\n- **主题导出**：支持导出主题配置，方便分享与备份\n- **自定义**：新增自定义相关内容，支持个性化配置\n- **4×2 桌面组件**：新增 4×2 桌面小部件，优化桌面展示效果\n\n## 26.08.02 内测版\n\n### 新增\n\n- 新增底部播放器卡片圆角调节功能，可自定义底部播放栏圆角大小\n- 小爱语音指令新增搜索结果前 20 首批量推送能力\n- 新增老年机/低端设备检测与适配，优化弱性能设备运行表现\n\n### 修复\n\n- 修复部分场景下「我的列表」界面无法侧滑返回的问题\n- 修复腾讯（QQ）音乐平台评论加载失败的问题\n\n### 优化\n\n- 优化小爱协同音源推送兼容性，扩展可推送平台范围\n- 优化部分小爱语音点歌指令\n- 完善暗色主题界面适配\n- 优化动态背景调节阈值（由 100 调整为 10）\n- 优化部分界面图标视觉效果\n\n### 移除\n\n- 移除 GitCode 相关功能\n- 移除未实现功能的遗留代码\n- 移除歌曲来源别名功能\n- 移除音频卸载功能\n- 移除滑动切歌功能\n\n## 26.08.01 — 新增小爱音箱兼容\n\n本次更新新增小爱音箱兼容，无需蓝牙配对，手机与音箱处于同一局域网即可通过小米云直连控制。\n\n**使用方式**：登录小米账号，绑定账号下的小爱音箱即可使用（测试设备：Xiaomi 智能音箱 Pro）。\n\n### 功能列表\n\n- **多平台语音点歌**：支持网易云、QQ音乐、酷狗、酷我、咪咕五个平台，通过语音或文字命令点播歌曲\n- **歌单推送**：支持推送 LX-X 本地歌单和在线歌单到音箱播放，推送后自动加载完整歌单\n- **播放控制**：支持继续播放、暂停、上一首、下一首、音量调节\n- **URL 传递**：通过 LX-X 解析音乐 URL 后直接推送到音箱播放\n- **手动推送**：在歌单或歌曲菜单中通过「推送小爱」手动推送到音箱\n- **通知栏保活**：新增通知栏保活机制，防止进程被系统回收\n\n## 历史版本 26.07.27 - 26.07.30\n\n- **迷你歌词字体设置**：新增迷你歌词字体大小配置\n- **歌词页播放控制开关**：新增歌词页是否显示播放器控制开关\n- **播放失败完整策略**：网络请求失败时自动尝试读取本地已下载文件播放\n- **列表渲染修复**：修复打开列表只渲染前12首的缺陷\n- **哔哩哔哩修复**：修复多P视频下载失败的问题\n- **hasMore 修复**：修复搜索末页无法加载的问题\n- **移除**「列表二次刷新」功能",
  ],
  buttons: [
    {
      text: "上一页",
      enabled: true,
      url: "",
      action: "prevPage"
    },
    {
      text: "下一页",
      enabled: true,
      url: "",
      action: "nextPage"
    },
    {
      text: "关闭",
      enabled: true,
      url: "",
      action: "close"
    }
  ]
}

// ===== 测试模式结束 =====

const address = [
  ['https://github.dpik.top/https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/announcement.json', 'direct'],
  ['https://raw.githubusercontent.com/WalnutBai/lx-lxwalnut-music-mobile/master/publish/announcement.json', 'direct'],
  ['https://cdn.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json', 'direct'],
  ['https://fastly.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json', 'direct'],
  ['https://gcore.jsdelivr.net/gh/WalnutBai/lx-lxwalnut-music-mobile/publish/announcement.json', 'direct'],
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
    console.log('[Announcement] Running in TEST MODE (本地 json), ID:', announcementData.announcementId)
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

  return promise.then((info) => {
    console.log('[Announcement] 成功节点:', index + 1, url)
    return info
  }).catch(async (err) => {
    console.log('[Announcement] 节点失败:', index + 1, '| 原因:', err.message || err)
    console.log('[Announcement] 完整错误:', JSON.stringify(err, null, 2))
    index++
    if (index >= address.length) throw err
    return getAnnouncementInfo(index)
  })
}