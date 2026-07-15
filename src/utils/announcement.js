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
