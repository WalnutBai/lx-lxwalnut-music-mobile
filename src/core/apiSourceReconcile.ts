/**
 * 「音源设置 ↔ 插件列表」一致性校验的纯逻辑层。
 *
 * 删除插件 / WebDAV 恢复覆盖插件列表后，`common.apiSource` 与
 * `common.apiSourceBySource` 可能仍指向已经不存在的插件 id，表现为全平台音源
 * 静默失效。这里只算「该怎么改」，落地由 `core/userApi.ts` 负责，
 * 因而可以被 Node 单测直接覆盖（见 scripts/autotest）。
 */

export interface PluginLike {
  id: string
}

export interface ApiSourceState {
  /** 设置里的当前音源（`common.apiSource`） */
  currentApiSource: string
  /** 按平台固定的插件（`common.apiSourceBySource`） */
  apiSourceBySource: Record<string, string>
}

export interface ApiSourceReconcilePlan {
  /** 需要改写当前音源时给出新值（未变更则为 undefined） */
  nextApiSource?: string
  /** 需要改写按平台固定项时给出新对象（未变更则为 undefined） */
  nextApiSourceBySource?: Record<string, string>
}

const defaultIsPluginId = (id: string) => /^user_api/.test(id)

export const planApiSourceReconcile = (input: {
  list: PluginLike[]
  /** 支持的在线音源 id 列表 */
  sources: string[]
  state: ApiSourceState
  isPluginId?: (id: string) => boolean
}): ApiSourceReconcilePlan => {
  const isPluginId = input.isPluginId ?? defaultIsPluginId
  const availableIds = new Set(input.list.map((api) => api.id))
  const plan: ApiSourceReconcilePlan = {}

  // 1) 按平台固定的插件：指向不存在的插件就删掉这一项
  const bySource = { ...input.state.apiSourceBySource }
  let bySourceChanged = false
  for (const source of input.sources) {
    const id = bySource[source]
    if (id && !availableIds.has(id)) {
      delete bySource[source]
      bySourceChanged = true
    }
  }
  if (bySourceChanged) plan.nextApiSourceBySource = bySource

  // 2) 当前音源：只处理插件 id（内置音源 id 不归这里管）
  const currentId = input.state.currentApiSource
  if (!currentId || !isPluginId(currentId) || availableIds.has(currentId)) return plan
  plan.nextApiSource = input.list[0]?.id ?? ''
  return plan
}
