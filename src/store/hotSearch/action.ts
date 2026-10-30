import state, { type Source } from './state'

export default {
  setList(source: Source, list: string[]) {
    const words = [...new Set(list.map((item) => item.trim()).filter(Boolean))]
    // ⚠️ 这里**不再截断**（原为 `words.slice(0, 20)`）。展示条数由 `core/hotSearch.ts` 的
    // `SHOW_SIZE = 18` 决定（下游 `UnifiedOnlineSearchScreen.kt:592` 的 `shuffled().take(18)`），
    // 数据层只负责去重。两处各截一次会让「到底显示几条」有两个答案。
    return (state.sourceList[source] = words)
  },
}
