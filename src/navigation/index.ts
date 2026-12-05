import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import commonActions from '@/store/common/action'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import commonState from '@/store/common/state'
import { shouldLockLandscape } from '@/utils/landscape'

let unRegisterEvent: ReturnType<
  ReturnType<typeof Navigation.events>['registerScreenPoppedListener']
>

function getOrientationForScreen(
  screenName: string,
  lockLandscape: boolean
): ('portrait' | 'landscape')[] {
  if (screenName === screenNames.VISUALIZER_SCREEN) return ['landscape']
  return lockLandscape ? ['landscape'] : []
}

export function applyOrientationToAll(): void {
  const lock = shouldLockLandscape()
  Navigation.setDefaultOptions({
    layout: {
      orientation: getOrientationForScreen('__default__', lock),
    },
  })
  for (const item of commonState.componentIds) {
    Navigation.mergeOptions(item.id, {
      layout: {
        orientation: getOrientationForScreen(item.name, lock),
      },
    })
  }
}

const init = (callback: () => void | Promise<void>) => {
  void initLogFilter()

  // Register all screens on launch
  registerScreens()

  if (unRegisterEvent) unRegisterEvent.remove()

  commonActions.resetComponentIds()
  applyOrientationToAll()
  unRegisterEvent = Navigation.events().registerScreenPoppedListener(({ componentId }) => {
    commonActions.removeComponentId(componentId)
  })
  onAppLaunched(() => {
    console.log('Register app launched listener')
    void callback()
  })
}

export * from './utils'
export * from './event'
export * from './hooks'

export { init, screenNames, navigations, applyOrientationToAll }
