import state, { type InitState } from './state'

const HISTORY_LIMIT = 100

let historyClearVersion = 0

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
    state.historyList = list.length > HISTORY_LIMIT ? list.slice(0, HISTORY_LIMIT) : list
  },
  addHistoryWord(word: string) {
    let index = state.historyList.indexOf(word)
    if (index == 0) return
    if (index > -1) state.historyList.splice(index, 1)
    state.historyList.unshift(word)
    if (state.historyList.length > HISTORY_LIMIT) state.historyList.length = HISTORY_LIMIT
    return [...state.historyList]
  },
  removeHistoryWord(index: number) {
    state.historyList.splice(index, 1)
    return [...state.historyList]
  },
  clearHistoryList() {
    state.historyList = []
    historyClearVersion += 1
    return state.historyList
  },
  getHistoryClearVersion() {
    return historyClearVersion
  },
}
