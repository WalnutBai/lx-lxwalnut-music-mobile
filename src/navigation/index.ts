import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import commonActions from '@/store/common/action'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import commonState from '@/store/common/state'
import { shouldForceOrientation } from '@/utils/landscape'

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
  // 自动车机会话下不主动锁 RNN 方向，交还投屏协议（对齐 v26.09.20）。
  // 横屏 UI 仍由 Dimensions 宽高比自动切换，两者互不影响。
  const force = shouldForceOrientation()
  Navigation.setDefaultOptions({
    layout: {
      orientation: getOrientationForScreen('__default__', force),
    },
  })
  for (const item of commonState.componentIds) {
    Navigation.mergeOptions(item.id, {
      layout: {
        orientation: getOrientationForScreen(item.name, force),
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
