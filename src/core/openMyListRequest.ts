let pendingListId: string | null = null


export const consumeOpenMyListRequest = (): string | null => {
  const listId = pendingListId
  pendingListId = null
  return listId
}
