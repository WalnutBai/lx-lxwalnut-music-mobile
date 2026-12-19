export const createPlaybackReturnTracker = (
  hostId: string,
  playerName: string,
  initiallyVisible: boolean
) => {
  let hostVisible = initiallyVisible
  let returnArmed = false
  return (event: { componentId: string; componentName: string }, isOriginalPage: boolean) => {
    if (event.componentId === hostId) {
      const refresh = returnArmed && isOriginalPage
      returnArmed = false
      hostVisible = isOriginalPage
      return refresh
    }
    if (hostVisible && isOriginalPage && event.componentName === playerName) returnArmed = true
    hostVisible = false
    return false
  }
}
