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
const TEST_MODE =false

// ===== 内测版公告 =====
// BETA_MODE = true: 显示内测版公告（硬编码内容，不联网）
// BETA_MODE = false: 正常流程
export const BETA_MODE = true

// ===== 内测版强制显示控制 =====
// BETA_FORCE_SHOW = true: 每次启动强制显示公告，用户可关闭但下次启动仍会弹出
// BETA_FORCE_SHOW = false: 正常关闭逻辑，用户点击关闭后下次不再显示
export const BETA_FORCE_SHOW = false

const betaAnnouncement = {
  announcementId: 'beta_260728',
  title: '🧪 26.07.28 Beta 测试版',
  content: [
    "## 🧪 26.07.28 Beta 测试版\n\n### 新增\n\n- **列表二次刷新**：在列表设置中新增了「列表二次刷新」功能，开启后列表首次加载或切换新列表时会自动触发额外刷新，以缓解某些列表无法完整加载的问题。该功能影响歌单列表、在线列表、搜索结果列表、专辑列表、相似歌手等多个列表组件",
    "## 🧪 26.07.27 Beta 测试版\n\n### 新增\n\n- **迷你歌词字体设置**：新增迷你歌词字体大小配置，可调节桌面歌词显示大小\n- **歌词页播放控制开关**：新增歌词页是否显示播放器控制开关\n- **播放失败完整策略**：完善播放失败时的降级策略，当网络请求失败或无网络连接时，自动尝试读取本地已下载的文件进行播放，而非直接跳过，提升离线播放体验\n\n### 修复\n\n- **响应体大小限制**：添加响应体大小限制，防止OOM内存溢出问题",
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
