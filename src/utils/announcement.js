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
export const BETA_MODE = false

const betaAnnouncement = {
  announcementId: 'beta_260723',
  title: '🧪 26.07.23 Beta 内测',
  content: [
    "## 通知\n\n现已开通用户反馈交流群\n\n群号：\n\n```\n739539492\n```\n\n如有使用问题、功能建议，均可进群反馈，问题无法保证全部解决。",
    "### 新增\n\n- **底部播放器**：新增「底层播放器背景不透明度」调节，控制底部播放栏背景透明度\n- **恢复原版播放器样式**：基本设置新增「恢复原版底部播放器样式」开关，开启切换为原版播放器布局\n- **逐字歌词**：新增逐字歌词逐字高亮显示功能\n- **横屏模式**：新增车机横屏与平板横屏支持\n- **并发下载**：新增多任务并发下载支持，提升批量下载效率\n- **下载管理**：新增「清空下载队列」功能，一键清除待下载任务\n- **WebDAV**：新增 Openlist 兼容支持（本地挂载服务器需填写本机IP，回环地址无法播放）\n- **播放交互**：新增进度条拖动时实时进度预览显示\n\n---\n\n### 优化\n\n- **歌词渲染**：优化歌词渲染效果\n- **音源管理**：从「基本设置」分离为独立板块，优化入口展示\n- **WebDAV封面**：WebDAV歌曲支持自动获取封面\n- **新UI界面**：优化新UI界面在不同主题下的文字色调，提升视觉一致性\n\n---\n\n### 修复\n\n- **侧边栏排序**：修复侧边栏未开启分数显示状态下排序异常Bug\n- **WebDAV备份**：修复WebDAV手动备份设置残缺问题，完整备份配置与音源\n- **侧边栏分组**：修复侧边栏未开启分组状态下排序异常Bug\n- **本地播放**：修复部分本地歌曲（文件名含特殊字符）无法播放异常\n- **横屏模式**：修复关闭横屏后部分操作强制回到横屏问题\n- **侧边栏展开**：修复侧边栏展开宽度计算为0，导致无法展开、全屏阴影卡死问题\n- **网易云登录**：修复网易云登录/取消Cookie偶发崩溃问题\n- **WY VIP播放**：修复WY VIP账号无法加载自定义源播放故障\n- **临时歌单**：修复临时歌单歌曲无法删除移除的问题\n- **心动模式**：修复回退网易云心动模式匹配逻辑\n\n---\n\n> 本版本为内测版，每次启动均会弹出此公告。如有问题请前往交流群反馈。",
    "### 📜 历史版本 · 🧪 26.07.22 Beta 内测\n\n### 优化&修复\n\n- **歌词渲染**：优化歌词渲染效果\n- **底部播放器**：新增「底层播放器背景不透明度」调节\n- **恢复原版播放器样式**：基本设置新增「恢复原版底部播放器样式」开关\n- **逐字歌词兼容**：修复部分不支持逐字歌词的歌曲误显示翻译内容的问题\n- **横屏歌词**：优化横屏歌词滚动性能\n\n---\n\n### 📜 历史版本 · 🧪 26.07.21 Beta 内测\n\n### 优化&修复\n\n- **侧边栏**：修复未开启分数显示状态下排序异常的 Bug\n- **逐字歌词**：新增逐字歌词逐字高亮显示功能",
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
