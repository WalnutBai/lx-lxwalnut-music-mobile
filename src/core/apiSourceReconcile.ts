export interface PluginLike {
  id: string
}

export interface ApiSourceState {
  currentApiSource: string
  apiSourceBySource: Record<string, string>
}

export interface ApiSourceReconcilePlan {
  nextApiSource?: string
  nextApiSourceBySource?: Record<string, string>
}

const defaultIsPluginId = (id: string) => /^user_api/.test(id)

export const planApiSourceReconcile = (input: {
  list: PluginLike[]
  sources: string[]
  state: ApiSourceState
  isPluginId?: (id: string) => boolean
}): ApiSourceReconcilePlan => {
  const isPluginId = input.isPluginId ?? defaultIsPluginId
  const availableIds = new Set(input.list.map((api) => api.id))
  const plan: ApiSourceReconcilePlan = {}

  const bySource = { ...input.state.apiSourceBySource }
  let bySourceChanged = false
  for (const source of input.sources) {
    const id = bySource[source]
    if (id && id !== 'linglan_api' && !(source === 'joox' && id === 'builtin') && !availableIds.has(id)) {
      delete bySource[source]
      bySourceChanged = true
    }
  }
  if (bySourceChanged) plan.nextApiSourceBySource = bySource

  const currentId = input.state.currentApiSource
  if (!currentId || !isPluginId(currentId) || availableIds.has(currentId)) return plan
  plan.nextApiSource = input.list[0]?.id ?? ''
  return plan
}
