import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import { removeComponentId } from '@/core/common'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import settingState from '@/store/setting/state'

let unRegisterEvent: ReturnType<
  ReturnType<typeof Navigation.events>['registerScreenPoppedListener']
>

const init = (callback: () => void | Promise<void>) => {
  // 初始化日志过滤器
  void initLogFilter()

  // Register all screens on launch
  registerScreens()

  if (unRegisterEvent) unRegisterEvent.remove()

  const lockLandscape = settingState.setting['common.lockLandscape']
  Navigation.setDefaultOptions({
    layout: {
      orientation: lockLandscape ? ['landscape'] : ['portrait'],
    },
  })
  unRegisterEvent = Navigation.events().registerScreenPoppedListener(({ componentId }) => {
    removeComponentId(componentId)
  })
  onAppLaunched(() => {
    console.log('Register app launched listener')
    void callback()
  })
}

export * from './utils'
export * from './event'
export * from './hooks'

export { init, screenNames, navigations }
