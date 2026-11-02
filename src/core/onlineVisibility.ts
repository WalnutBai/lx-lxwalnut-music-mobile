import settingState from '@/store/setting/state'

export const ONLINE_MODULES: LX.OnlineModuleKey[] = ['home', 'songlist', 'leaderboard', 'search']

export const ONLINE_PLATFORMS: LX.OnlinePlatformId[] = ['kw', 'kg', 'tx', 'wy', 'mg', 'bilibili']

export const PLATFORM_MODULES: Record<LX.OnlinePlatformId, LX.OnlineModuleKey[]> = {
  kw: ONLINE_MODULES,
  kg: ONLINE_MODULES,
  tx: ONLINE_MODULES,
  wy: ONLINE_MODULES,
  mg: ONLINE_MODULES,
  bilibili: ['search'],
}

export const isOnlinePlatformVisible = (
  source: string,
  module: LX.OnlineModuleKey
): boolean => {
  const map = (settingState.setting as any)?.['online.platformVisibility'] as
    | LX.OnlinePlatformVisibility
    | undefined
  return map?.[source as LX.OnlineSource]?.[module] !== false
}

export const isSearchPlatformEnabled = (source: string): boolean => {
  return isOnlinePlatformVisible(source, 'search')
}

export const filterVisibleSources = <T extends string>(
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
