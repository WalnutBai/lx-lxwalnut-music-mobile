export type MyListCategory = 'created' | 'collected'

export const getUserListOrigin = (list: LX.List.UserListInfo): MyListCategory =>
  list.origin === 'created' || (!list.origin && !list.source && !list.sourceListId)
    ? 'created'
    : 'collected'
