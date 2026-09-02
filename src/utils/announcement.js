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
  announcementId: 'beta_260819_1',
  title: '🧪 26.08.19 Beta 测试版',
  content: [
    '## 更新内容\n\n- **匹配机制修复**：修复部分疑似值的匹配机制问题，提升数据识别准确性。\n- **暗色模式主动切换**：新增手动切换暗色/亮色主题的功能，不再仅依赖系统自动判断。\n- **播放页常亮**：新增播放页屏幕常亮功能，播放音乐时屏幕不会自动熄灭。\n- **418错误修复**：修复播放时 418 错误无法处理的问题。\n- **暗色字体修复**：修复暗色模式下字体无法正常加载的 bug。\n- **歌曲映射修复**：修复部分歌曲映射顺序的 bug。\n- **本地逐字歌词修复**：修复本地歌曲无法识别逐字歌词元数据的 bug。\n- **自定义字体**：主题设置新增自定义字体功能，支持选择系统或自定义字体样式。\n- **歌手专辑元数据修复**：修复网易、酷狗歌手专辑界面歌曲元数据丢失的 bug。\n- **详情页返回修复**：修复部分情况下播放详情页需要多次返回的问题。\n- **歌单位置记忆**：新增用户歌单添加位置记忆功能，添加歌曲后自动回到原位置。\n- **网易音质修复**：修复 15v2 版本在处理 14 版本修复的 418 错误时，导致 15v1 网易平台无法识别高音质的 bug。\n- **元数据标签修复**：修复网易云、酷狗、QQ 三个平台的元数据丢失问题，从原版导入的历史数据下次播放时自动补全。\n- **播放控制器隐藏**：旧版播放详情页的播放控制器现在支持隐藏。\n- **音源测试优化**：调整音源测试部分功能逻辑，显著提升了测试速度。',
    '',
    '## 版本记录\n\n- **26.08.17 Beta**：匹配机制修复、暗色模式主动切换、播放页常亮\n- **26.08.16 Beta**：418 错误无法处理、暗色模式字体加载问题\n- **26.08.15 Beta**：音源测试优化、歌曲映射修复、在线获取逻辑加固、本地逐字歌词修复、自定义字体、歌手专辑元数据修复、详情页返回修复、歌单位置记忆、网易高音质识别修复\n- **26.08.13 Beta**：网易云/酷狗/QQ 元数据标签修复、播放控制器隐藏、音源测试优化',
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
