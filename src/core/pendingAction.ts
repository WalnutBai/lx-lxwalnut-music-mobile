type PendingAction = {
  type: 'searchFocus' | 'songlistImport'
  data?: any
}

let pendingAction: PendingAction | null = null

export const setPendingAction = (action: PendingAction) => {
  pendingAction = action
}

