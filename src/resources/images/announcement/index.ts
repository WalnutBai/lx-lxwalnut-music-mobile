// 公告图片映射（本地开发用）
// 图片存放在 publish/images/ 目录

const announcementImages: Record<string, ReturnType<typeof require>> = {
  'file-20260708222932251.png': require('../../../../publish/images/file-20260708222932251.png'),
  'file-20260708222550999.png': require('../../../../publish/images/file-20260708222550999.png'),
  'file-20260708232224175.png': require('../../../../publish/images/file-20260708232224175.png'),
  'file-20260708232314968.png': require('../../../../publish/images/file-20260708232314968.png'),
  '1c13924e65fcddedc77e6b6733f343b1.jpg': require('../../../../publish/images/1c13924e65fcddedc77e6b6733f343b1.jpg'),
}

export default announcementImages
