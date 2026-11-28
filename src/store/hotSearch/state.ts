import musicSdk from '@/utils/musicSdk'

export declare type Source = LX.OnlineSource | 'all'

type SourceLists = Partial<Record<Source, string[]>>

export interface InitState {
  sources: Source[]
  sourceList: SourceLists
}

const HOT_SEARCH_SOURCES: LX.OnlineSource[] = ['kg', 'tx', 'wy', 'kw', 'mg']

const state: InitState = {
  sources: [],
  sourceList: {
    all: [],
  },
}

export type HotSearchModule = { getList: () => Promise<{ list: string[] }> }

for (const source of HOT_SEARCH_SOURCES) {
  const hotSearch = (musicSdk[source] as { hotSearch?: HotSearchModule } | undefined)?.hotSearch
  if (!hotSearch) continue
  state.sources.push(source)
  state.sourceList[source] = []
}
state.sources.push('all')

export default state
