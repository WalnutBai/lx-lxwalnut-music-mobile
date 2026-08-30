let refreshHandler: (() => Promise<boolean>) | null = null
let refreshPromise: Promise<boolean> | null = null

export const registerXiaomiCookieRefreshHandler = (handler: () => Promise<boolean>) => {
  refreshHandler = handler
  return () => {
    if (refreshHandler === handler) refreshHandler = null
  }
}

export const refreshXiaomiCookie = async (): Promise<boolean> => {
  if (!refreshHandler) return false
  if (!refreshPromise) {
    refreshPromise = refreshHandler().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}
