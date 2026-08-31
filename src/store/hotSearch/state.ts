import musicSdk from '@/utils/musicSdk'

export declare type Source = LX.OnlineSource | 'all'

type SourceLists = Partial<Record<Source, string[]>>

export interface InitState {
  sources: Source[]
  sourceList: SourceLists
}

const HOT_SEARCH_SOURCES: LX.OnlineSource[] = ['kg', 'tx', 'wy']

const state: InitState = {
  sources: [],
  sourceList: {
    all: [],
  },
}

for (const source of HOT_SEARCH_SOURCES) {
  if (!musicSdk[source]?.hotSearch) continue
  state.sources.push(source)
  state.sourceList[source] = []
}
state.sources.push('all')

export default state
