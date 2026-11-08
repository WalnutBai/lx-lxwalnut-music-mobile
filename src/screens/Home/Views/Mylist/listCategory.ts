export type MyListCategory = 'created' | 'collected'

type AnyListInfo = LX.List.UserListInfo | LX.List.MyDefaultListInfo | LX.List.MyLoveListInfo

export const getUserListOrigin = (list: AnyListInfo): MyListCategory => {
  const origin = 'origin' in list ? list.origin : undefined
  const source = 'source' in list ? list.source : undefined
  const sourceListId = 'sourceListId' in list ? list.sourceListId : undefined
  return origin === 'created' || (!origin && !source && !sourceListId) ? 'created' : 'collected'
}

/**
 * 收藏歌单的类型守卫：只有同时带 `source` 与 `sourceListId` 的本地列表
 * 才是「在线歌单的镜像」，才能走 `syncSourceList()` 回源更新。
 */
export const isCollectedListInfo = (list: AnyListInfo): list is LX.List.CollectedListInfo =>
  getUserListOrigin(list) === 'collected' &&
  'source' in list &&
  'sourceListId' in list &&
  Boolean(list.source) &&
  Boolean(list.sourceListId)
