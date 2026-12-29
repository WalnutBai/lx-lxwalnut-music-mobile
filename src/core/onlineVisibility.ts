import settingState from '@/store/setting/state'

const ONLINE_MODULES: LX.OnlineModuleKey[] = ['home', 'songlist', 'leaderboard', 'search']

export const ONLINE_PLATFORMS: LX.OnlinePlatformId[] = [
  'kw',
  'kg',
  'tx',
  'wy',
  'mg',
  'qs',
  'joox',
  'am',
  'bilibili',
]

export const PLATFORM_MODULES: Record<LX.OnlinePlatformId, LX.OnlineModuleKey[]> = {
  kw: ONLINE_MODULES,
  kg: ONLINE_MODULES,
  tx: ONLINE_MODULES,
  wy: ONLINE_MODULES,
  mg: ONLINE_MODULES,
  // 汽水目前只有搜索 + 取流，没有歌单 / 排行榜 / 推荐流
  qs: ['search'],
  // JOOX 只有搜索 + 取流 + 歌词/封面，没有歌单 / 排行榜 / 推荐流
  joox: ['search'],
  // Apple Music 完全由插件提供搜索/取流/歌词/封面
  am: ['search'],
  bilibili: ['search'],
}

export const isOnlinePlatformVisible = (source: string, module: LX.OnlineModuleKey): boolean => {
  const map = (settingState.setting as any)?.['online.platformVisibility'] as
    LX.OnlinePlatformVisibility | undefined
  return map?.[source as LX.OnlineSource]?.[module] !== false
}

export const isSearchPlatformEnabled = (source: string): boolean => {
  return isOnlinePlatformVisible(source, 'search')
}

const filterVisibleSources = <T extends string>(
  list: readonly T[],
  module: LX.OnlineModuleKey
): T[] => list.filter((item) => item === 'all' || isOnlinePlatformVisible(item, module))

export const filterVisibleSourcesOrAll = <T extends string>(
  list: readonly T[],
  module: LX.OnlineModuleKey
): T[] => {
  const visible = filterVisibleSources(list, module)
  return visible.length ? visible : list.slice()
}
