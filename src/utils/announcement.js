import { httpGet } from '@/utils/request'
import announcementData from '../../publish/announcement.json'
import { getAccelOrder, rawFileUrl } from '@/utils/githubAccel'

// Local announcement testing: read publish/announcement.json and always show the modal.
export const DEBUG_MODE = true

const TEST_MODE = true

export const BETA_MODE = false

export const BETA_FORCE_SHOW = false

const betaAnnouncement = {
  announcementId: 'beta_260927_1',
  title: '9.27 Beta 测试版',
  content: [
    `## 9.27 Beta

### 优化

- 优化部分界面卡片的左右横向滚动体验
- 优化逐字歌词渲染时的换行表现

### 修复

- 修复断网时无法读取本地缓存进行播放的问题 (本版本生效,之前所有的缓存自行清除)
- 修复部分音源无法完成音质测试的问题`,
    `## 历史日志

## 9.25 Beta

### 新增

- 悬浮播放器左边距、下边距调节

### 优化

- 优化部分情境下的卡顿问题
- 加强解码器解码能力
- 恢复原版底部播放器样式开关

### 修复

- 修复部分音源母带级音质无法播放的问题
- 修复部分源测试环境下测试完全失败却仍返回母带音质的问题`,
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

const MAX_FETCH_ATTEMPTS = 8

const announcementUrl = rawFileUrl('publish/announcement.json')

const request = async (url, retryNum = 0) => {
  return new Promise((resolve, reject) => {
    httpGet(
      url,
      {
        timeout: 10000,
      },
      (err, resp, body) => {
        if (err || resp.statusCode != 200) {
          ++retryNum >= 2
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

export const getAnnouncementInfo = async () => {
  if (BETA_MODE) {
    return { ...betaAnnouncement }
  }

  if (TEST_MODE) {
    return { ...announcementData }
  }

  const candidates = await getAccelOrder(announcementUrl)
  const attempts = Math.min(candidates.length, MAX_FETCH_ATTEMPTS)

  let lastError = null
  for (let i = 0; i < attempts; i++) {
    const candidate = candidates[i]
    try {
      return await getDirectInfo(candidate.url)
    } catch (err) {
      lastError = err
    }
  }

  throw lastError
}
