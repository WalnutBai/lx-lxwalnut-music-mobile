import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import commonActions from '@/store/common/action'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import commonState from '@/store/common/state'
import { COMPONENT_IDS } from '@/config/constant'
import { setScreenOrientation } from '@/utils/nativeModules/utils'
import { shouldLockLandscape } from '@/utils/landscape'

let unRegisterEvent: ReturnType<
  ReturnType<typeof Navigation.events>['registerScreenPoppedListener']
>

function applyOrientationToAll(): void {
  const lock = shouldLockLandscape()
  // RNN cannot clear a saved per-screen orientation with []; only the default is replaced.
  Navigation.setDefaultOptions({ layout: { orientation: lock ? ['landscape'] : [] } })
  const active = commonState.componentIds[commonState.componentIds.length - 1]
  setScreenOrientation(lock || active?.name === COMPONENT_IDS.visualizer ? 'landscape' : 'auto')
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
