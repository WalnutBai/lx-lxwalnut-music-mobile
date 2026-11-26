import { fetchViaAccel, rawFileUrl } from '@/utils/githubAccel'

const announcementUrl = rawFileUrl('publish/announcement.json')

export const getAnnouncementInfo = async () =>
  fetchViaAccel(announcementUrl, (info) => info != null && info.announcementId != null)
