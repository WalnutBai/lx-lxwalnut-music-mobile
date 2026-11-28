export type HomePageEvent = 'navActiveIdUpdated' | 'themeUpdated' | 'languageChanged'

export type HomePageAction = 'show' | 'hide' | 'remount' | 'ignore'

export const decideHomePageAction = (input: {
  event: HomePageEvent
  pageId: string
  navActiveId: string
  targetId?: string
}): HomePageAction => {
  const isCurrent = input.navActiveId === input.pageId

  if (input.event === 'navActiveIdUpdated') {
    return input.targetId === input.pageId ? 'show' : 'ignore'
  }

  if (!isCurrent) return 'hide'

  return input.event === 'languageChanged' ? 'remount' : 'ignore'
}
