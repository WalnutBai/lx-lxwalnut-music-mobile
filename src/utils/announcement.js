import announcementData from '../../publish/announcement.json'
import { fetchViaAccel, rawFileUrl } from '@/utils/githubAccel'

// Debug mode: use the bundled publish/announcement.json and always show it.
// Release mode: fetch the remote announcement and de-duplicate by announcementId.
export const DEBUG_MODE = false

const announcementUrl = rawFileUrl('publish/announcement.json')

export const getAnnouncementInfo = async () => {
  if (DEBUG_MODE) {
    return { ...announcementData }
  }

  return fetchViaAccel(announcementUrl, (info) => info != null && info.announcementId != null)
}
