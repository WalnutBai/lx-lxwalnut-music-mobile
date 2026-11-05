import { Animated } from 'react-native'


export const homePageTransitionProgress = new Animated.Value(0)


let settleHandler: (() => void) | null = null

export const registerHomePageSettle = (handler: () => void) => {
  settleHandler = handler
  return () => {
    if (settleHandler === handler) settleHandler = null
  }
}

export const notifyHomePageSettle = () => {
  settleHandler?.()
}

let openInstantHandler: (() => void) | null = null

export const registerHomePageOpenInstant = (handler: () => void) => {
  openInstantHandler = handler
  return () => {
    if (openInstantHandler === handler) openInstantHandler = null
  }
}

export const notifyHomePageOpenInstant = () => {
  openInstantHandler?.()
}
