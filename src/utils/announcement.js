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

const betaAnnouncement = {
  announcementId: 'beta_260717',
  title: '🧪 26.07.17 Beta 内测',
  content: [
    "### 优化&修复\n\n- **WebDAV**：新增 Openlist 兼容支持，限制条件：服务器需填写本机IP，回环地址无法正常播放\n- **VIP源播放**：修复WY VIP账号无法加载自定义源播放的故障\n- **播放交互**：新增进度条拖动时实时进度预览显示\n- **列表Bug**：修复临时歌单歌曲无法删除移除的问题\n- **心动模式**：回退网易云心动模式匹配逻辑\n- **WebDAV封面**：WebDAV歌曲支持自动获取封面\n\n---\n\n> 本版本为内测版，每次启动均会弹出此公告。如有问题请前往交流群反馈。",
  ],
  image: [""],
  buttons: [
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
