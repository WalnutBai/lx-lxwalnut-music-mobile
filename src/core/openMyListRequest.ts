import { LIST_IDS } from '@/config/constant'

/**
 * 「打开我的列表某歌单详情」的跨挂载请求。
 *
 * 使用场景：样式四「我的」页点「我的收藏」卡片 → 直接进入收藏歌单详情视图。
 * 跳转方先写入请求，再切 nav_love；「我的列表」页（MylistPage）是按需挂载的
 * （navActiveId 切过去后 rAF 才 setVisible），此刻可能尚未挂载，事件会丢——
 * 所以请求经本模块变量传递，NewListUI 挂载时消费；已挂载时由 openMyList
 * 事件触发消费（见 NewListUI），两条路都收敛到同一个变量，幂等。
 *
 * 目前唯一调用点是「我的收藏」（LIST_IDS.LOVE），保留通用签名以便后续复用。
 */
let pendingListId: string | null = null

export const requestOpenMyList = (listId: string) => {
  pendingListId = listId
}

export const consumeOpenMyListRequest = (): string | null => {
  const listId = pendingListId
  pendingListId = null
  return listId
}
