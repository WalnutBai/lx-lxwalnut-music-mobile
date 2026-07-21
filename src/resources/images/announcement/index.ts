// 公告图片映射（本地开发用）
// 图片存放在 publish/images/ 目录

const announcementImages: Record<string, ReturnType<typeof require>> = {
  'page1.png': require('../../../../publish/images/page1.png'),
  'page2.png': require('../../../../publish/images/page2.png'),
  'page3.1.png': require('../../../../publish/images/page3.1.png'),
  'page3.2.png': require('../../../../publish/images/page3.2.png'),
  'page21.png': require('../../../../publish/images/page21.png'),
}

export default announcementImages
