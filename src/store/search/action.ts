import state, { type InitState } from './state'
//   saveSearchHistoryList(list)
// }, 500)

//   historyList.push(...(await getSearchHistoryList() ?? []))
//   isInitedSearchHistory = true
// }
//   historyList.unshift(word)
//   saveSearchHistoryListThrottle(toRaw(historyList))
// }
//   historyList.splice(index, 1)
//   saveSearchHistoryListThrottle(toRaw(historyList))
// }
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
