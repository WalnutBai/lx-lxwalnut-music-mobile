import state, { type InitState } from './state'
// let isInitedSearchHistory = false
// const saveSearchHistoryListThrottle = throttle((list: LX.List.SearchHistoryList) => {
//   saveSearchHistoryList(list)
// }, 500)

// export const getHistoryList = async() => {
//   if (isInitedSearchHistory) return
//   historyList.push(...(await getSearchHistoryList() ?? []))
//   isInitedSearchHistory = true
// }
// export const addHistoryWord = async(word: string) => {
//   if (!appSetting['search.isShowHistorySearch']) return
//   if (!isInitedSearchHistory) await getHistoryList()
//   let index = historyList.indexOf(word)
//   if (index > -1) historyList.splice(index, 1)
//   if (historyList.length >= 15) historyList.splice(14, historyList.length - 14)
//   historyList.unshift(word)
//   saveSearchHistoryListThrottle(toRaw(historyList))
// }
// export const removeHistoryWord = (index: number) => {
//   historyList.splice(index, 1)
//   saveSearchHistoryListThrottle(toRaw(historyList))
// }
// export const clearHistoryList = (id: string) => {
//   historyList.splice(0, historyList.length)
//   saveSearchHistoryList([])
// }

export default {
  setSearchType(type: InitState['searchType']) {
    state.searchType = type
  },
  setSearchText(text: string) {
    state.searchText = text
  },
  setTipListInfo(
    keyword: InitState['tipListInfo']['text'],
    source: InitState['tipListInfo']['source']
  ) {
    state.tipListInfo.text = keyword
    state.tipListInfo.source = source
  },
  setTipList(list: InitState['tipListInfo']['list']) {
    state.tipListInfo.list = list
  },
  setHistoryWord(list: string[]) {
    state.historyList = list
  },
  addHistoryWord(word: string) {
    let index = state.historyList.indexOf(word)
    if (index == 0) return
    if (index > -1) state.historyList.splice(index, 1)
    /*
      移除「上限 15」的截断（2026-10-30，与下游 1:1）。

      旧写法是 `if (state.historyList.length >= 15) splice(14, …)`，即只保留 14 条 + 新词。
      下游（`F:\Work\XTCMusic\xktmusic`，Kotlin/Compose）**不设上限**：
      `SettingsManager.kt:165-179` 的读写路径没有任何截断，`:152` 的注释自己写着「不设上限，一直累积」。
      搜索域为此专门核过一次——`UnifiedOnlineSearchScreen.kt:779` 那句「历史上限 30」是**错注释**，别照抄。
      （下游真正带上限的只有「库内搜索」那一页：20 条，属另一套实现，与这里不是同一条链。）

      ⚠️ 影响面：`@search_history_list`（`config/constant.ts:74`）会无上限增长。单条是短字符串，
      `plugins/storage.ts:15` 的 500000 字符分片阈值下要上万条才会触发分片，所以不额外加保险数字——
      加一个下游没有的上限，就又成了「看起来像复刻、实际不一致」。用户仍可整块清空（`clearHistoryList`）。
    */
    state.historyList.unshift(word)
    return [...state.historyList]
  },
  removeHistoryWord(index: number) {
    state.historyList.splice(index, 1)
    return [...state.historyList]
  },
  clearHistoryList() {
    state.historyList = []
    return state.historyList
  },
}
