import type { SearchType } from '@/store/search/state'
import { setNavActiveId } from '@/core/common'
import { saveSearchSetting } from '@/utils/data'
import { setSearchText, addHistoryWord } from '@/core/search/search'
import { setPendingAction } from '@/core/pendingAction'

const PLATFORM_MAP: Record<string, string> = {
  kw: 'kw',
  kg: 'kg',
  tx: 'tx',
  wy: 'wy',
  mg: 'mg',
  bilibili: 'bilibili',
}

const TYPE_MAP: Record<string, string> = {
  music: 'music',
  songlist: 'songlist',
  singer: 'singer',
  album: 'album',
  mv: 'mv',
}

const handleSearch = async (params: Record<string, any>) => {
  const { keyword, platform, type } = params

  let source = ''
  // 声明在函数作用域：下方 searchDeepLink 也需要引用（原先未声明，触发即 ReferenceError）
  let searchType: string | undefined
  if (platform) {
    source = PLATFORM_MAP[platform] || platform
    const validSources = ['kw', 'kg', 'tx', 'wy', 'mg', 'bilibili']
    if (!validSources.includes(source)) {
      throw new Error(`Unknown platform: ${platform}`)
    }
    await saveSearchSetting({ source })
  }

  if (type) {
    searchType = TYPE_MAP[type] || type
    const validTypes = ['music', 'songlist', 'singer', 'album', 'mv']
    if (!validTypes.includes(searchType)) {
      throw new Error(`Unknown search type: ${type}`)
    }
    await saveSearchSetting({ type: searchType as SearchType })
  }

  setNavActiveId('nav_search')

  if (keyword) {
    setSearchText(keyword)
    await addHistoryWord(keyword)
    global.app_event.searchDeepLink(keyword, source, searchType)
  } else {
    setPendingAction({ type: 'searchFocus' })
  }
}

export const handleSearchAction = async (_action: string, params: Record<string, any>) => {
  await handleSearch(params)
}
