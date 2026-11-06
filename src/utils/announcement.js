import { httpGet } from '@/utils/request'
import announcementData from '../../publish/announcement.json'
import { getAccelOrder, rawFileUrl } from '@/utils/githubAccel'

// Debug mode: use the bundled publish/announcement.json and always show it.
// Release mode: fetch the remote announcement and de-duplicate by announcementId.
export const DEBUG_MODE = false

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
  if (DEBUG_MODE) {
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
