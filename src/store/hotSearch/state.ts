import musicSdk from '@/utils/musicSdk'

export declare type Source = LX.OnlineSource | 'all'

type SourceLists = Partial<Record<Source, string[]>>

export interface InitState {
  sources: Source[]
  sourceList: SourceLists
}

/*
  热搜源登记表 —— 与下游同步（2026-10-30）。

  下游（`F:\Work\XTCMusic\xktmusic`，Kotlin/Compose）的做法是 `fetchHotSearchPool()`（`OnlineSearchService.kt:2346`）
  **五平台并行取、交替轮转合并、跨平台去重、池上限 400**，界面只随机取 18 条（`UnifiedOnlineSearchScreen.kt:592`）。

  这里原先只登记三家（kg/tx/wy）—— 而 `src/utils/musicSdk/{kw,mg}/hotSearch.js` 其实早就存在且接口一致
  （都导出 `getList()`，见 `kw/hotSearch.js:5`、`mg/hotSearch.js:5`；mg 的 `filterList`（`mg/hotSearch.js:16`）
  已经按 `resourceType == 'song'` 过滤，和下游同口径）。所以补齐到五家不需要新增取数代码。

  ⚠️ 下面循环自带守卫 `if (!musicSdk[source]?.hotSearch) continue`：某平台若没实现热搜模块会自动跳过，
  不会把空数组塞进池子。bilibili / qs 没有 `hotSearch`，别加进来。

  ⚠️ 这只是**数据源**层面的补齐，不等于已经实现下游的「400 池 + 随机 18」语义：
  `store/hotSearch/action.ts:6` 仍按当前 UI 的需要截断 20 条，`core/hotSearch.ts:60-90` 仍是「按日轮转、每批 20、
  看完弹今日暂无更多」的旧语义。新语义的池子持久化与取数改由搜索域的第二段实现，键空间见
  `.workbuddy/memory/域-数据.md` 第 9 节。
*/
const HOT_SEARCH_SOURCES: LX.OnlineSource[] = ['kg', 'tx', 'wy', 'kw', 'mg']

const state: InitState = {
  sources: [],
  sourceList: {
    all: [],
  },
}

/**
 * 热搜模块的最小类型。
 *
 * ⚠️ `musicSdk` 的联合类型里没有统一声明 `hotSearch`（各平台是按需实现的模块），所以这里只做一次
 * 收口断言，**不要在别处再写 `as any`**。`core/hotSearch.ts` 从这里 import 复用同一个类型。
 * 需要正式声明应该由 `utils/musicSdk` 补（那是源流域的文件，我不动）。
 */
export type HotSearchModule = { getList: () => Promise<{ list: string[] }> }

for (const source of HOT_SEARCH_SOURCES) {
  const hotSearch = (musicSdk[source] as { hotSearch?: HotSearchModule } | undefined)?.hotSearch
  if (!hotSearch) continue
  state.sources.push(source)
  state.sourceList[source] = []
}
state.sources.push('all')

export default state
