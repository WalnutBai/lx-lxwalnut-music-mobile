import { httpGet } from '@/utils/request'

// ===== 公告调试开关 =====
// DEBUG_MODE        = true : 调试模式，每次启动直接弹出公告（忽略ID检查）
//                    false: 正常模式，只有ID变化时才弹出公告
// TEST_MODE         = true : 使用本文件内联的本地测试数据（testAnnouncementData），不联网
//                    false: 走远程拉取（address 列表）
// USE_PRIVATE_REPO  = true : 远程拉取时指向私有开发仓库 WalnutBai/lx-x
//                    false（默认）: 远程拉取时指向发布仓库 WalnutBai/lx-lxwalnut-music-mobile
//   ⚠️ USE_PRIVATE_REPO 仅在 TEST_MODE = false 时生效；
//      TEST_MODE = true 时走内联测试数据，根本不会用到 address 地址列表。
export const DEBUG_MODE = true
const TEST_MODE = false
const USE_PRIVATE_REPO = true

const ANNOUNCEMENT_REPO = USE_PRIVATE_REPO
  ? 'WalnutBai/lx-x'
  : 'WalnutBai/lx-lxwalnut-music-mobile'

const testAnnouncementData = {
  announcementId: '4',
  title: '🎉 更新说明',
  content: [
    '## 通知\n\n开启了反馈群\n\n群号：\n\n```\n739539492\n```\n\n遇到问题、提建议可以来但不一定回复',
    '## 新增：歌曲缓存 URL 按钮\n\n- 新增**缓存命中机制**开关\n- **自行选择是否启用**\n    - 开启：优先命中已缓存资源，节省流量，降低请求\n    - 关闭：每次都会发起新的请求\n    - 注意：关闭后音频预加载将变得没意义，建议同时关闭。\n\n![缓存 URL](local://page1.png)',
    '## 新增：批量下载\n\n「我的列表」等相关列表现已支持**批量下载**。\n\n- 勾选多首歌曲一键批量下载\n\n![批量下载](local://page2.png)',
    '## WebDAV 增强\n\n- WebDAV ：支持**链式播放**\n- 支持**直接下载到 WebDAV**，\n- 侧边栏 WebDAV 配置页可指定上传目录\n\n![WebDAV 1](local://page3.1.png)\n\n![WebDAV 2](local://page3.2.png)',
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
  [`https://github.dpik.top/https://raw.githubusercontent.com/${ANNOUNCEMENT_REPO}/master/publish/announcement.json`, 'direct'],
  [`https://raw.githubusercontent.com/${ANNOUNCEMENT_REPO}/master/publish/announcement.json`, 'direct'],
  [`https://cdn.jsdelivr.net/gh/${ANNOUNCEMENT_REPO}/publish/announcement.json`, 'direct'],
  [`https://fastly.jsdelivr.net/gh/${ANNOUNCEMENT_REPO}/publish/announcement.json`, 'direct'],
  [`https://gcore.jsdelivr.net/gh/${ANNOUNCEMENT_REPO}/publish/announcement.json`, 'direct'],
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
