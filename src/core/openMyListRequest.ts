import { LIST_IDS } from '@/config/constant'

let pendingListId: string | null = null

export const requestOpenMyList = (listId: string) => {
  pendingListId = listId
}

export const consumeOpenMyListRequest = (): string | null => {
  const listId = pendingListId
  pendingListId = null
  return listId
}
