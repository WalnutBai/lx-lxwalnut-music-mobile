import { httpGet } from '@/utils/request'

// ===== 调试开关 =====
// DEBUG_MODE = true: 调试模式，每次启动直接弹出公告（忽略ID检查）
// DEBUG_MODE = false: 正常模式，只有ID变化时才弹出公告
export const DEBUG_MODE = false

// ===== 本地测试模式 =====
// 将 TEST_MODE 设为 true 使用本地测试数据
// 将 TEST_MODE 设为 false 使用远程 GitHub 数据
const TEST_MODE = false

const testAnnouncementData = {
  announcementId: '1',
  title: '🎉 更新说明',
  content: [
    '## 优化\n\n1. 完全重构音源测试功能，测试准确率提升至90%以上\n2. 音源测试页面新增更详细信息展示\n\n![音源测试][200](local://file-20260708222932251.png)',
    '## 功能提醒\n\n1. 现在的侧边栏支持分组显示了\n\n![侧边栏分组](local://file-20260708232314968.png)\n\n    开关在设置界面\n\n![设置开关][90](local://file-20260708232224175.png)',
    '## 新增\n\n1. 播放界面展示当前实际播放音源平台\n2. 播放界面展示当前实际播放音质\n\n![播放界面][90](local://file-20260708222550999.png)\n\n    - 对应控制开关放置于播放器设置内，可自由开启/关闭\n3. 播放设置新增音质搜索展示功能\n\n    - 提示：页面显示的最高音质仅代表音源存在该规格，不保证可正常播放',
    '## 常见问题\n\n**问:** 为什么 QQ 猜你喜欢歌单或者部分歌单显示加载失败或者到底了？\n\n**答:** Cookie 到期了，重新登录即可。',
  ],
  image: [
    '',
    '',
    '',
    '',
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
  // 本地测试模式：直接返回测试数据
  // 每次调用都返回新对象，确保 ID 变化能被检测到
  if (TEST_MODE) {
    console.log('[Announcement] Running in TEST MODE, ID:', testAnnouncementData.announcementId)
    return { ...testAnnouncementData }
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
