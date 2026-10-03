export type MyListCategory = 'created' | 'collected'

// 参数接受 allList 的任一联合成员（MyDefaultListInfo/MyLoveListInfo 没有 origin 字段，
// 若用 Pick<UserListInfo,...> 的纯可选结构会触发 TS weak-type 检查报「无公共属性」）
type AnyListInfo = LX.List.UserListInfo | LX.List.MyDefaultListInfo | LX.List.MyLoveListInfo

export const getUserListOrigin = (list: AnyListInfo): MyListCategory => {
  // 内置列表（试听/收藏）没有这三个字段，'x' in list 窄化后取 undefined，
  // 走 created 分支——与原实现对「无字段对象」的行为一致
  const origin = 'origin' in list ? list.origin : undefined
  const source = 'source' in list ? list.source : undefined
  const sourceListId = 'sourceListId' in list ? list.sourceListId : undefined
  return origin === 'created' || (!origin && !source && !sourceListId) ? 'created' : 'collected'
}
