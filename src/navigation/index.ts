import { Navigation } from 'react-native-navigation'
import * as screenNames from './screenNames'
import * as navigations from './navigation'
import registerScreens from './registerScreens'
import commonActions from '@/store/common/action'
import { onAppLaunched } from './regLaunchedEvent'
import { initLogFilter } from '@/utils/debugLog'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'

let unRegisterEvent: ReturnType<
  ReturnType<typeof Navigation.events>['registerScreenPoppedListener']
>

// 计算某个屏幕应有的方向（单一规则，避免多套机制互相打架）：
// - 可视化（Web 播放）永远横屏；
// - 其余屏幕：强制横屏开 → 横屏；关 → 跟随传感器（竖/横皆可）。
function getOrientationForScreen(
  screenName: string,
  lockLandscape: boolean
): ('portrait' | 'landscape')[] {
  if (screenName === screenNames.VISUALIZER_SCREEN) return ['landscape']
  return lockLandscape ? ['landscape'] : ['portrait', 'landscape']
}

// 唯一事实来源：以 RNN 声明式 orientation 为准（屏幕从第一帧起就按正确方向布局，不闪）。
// 同时把「默认方向」与「所有已挂载屏幕」一次性同步 —— 这样「强制横屏」开关切换时，
// 当前界面与其它已挂载界面都会立即按新策略旋转，不会出现「卡在旧方向 / 闪一下」。
export function applyOrientationToAll(): void {
  const lock = settingState.setting['common.lockLandscape']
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
  // 初始化日志过滤器
  void initLogFilter()

  // Register all screens on launch
  registerScreens()

  if (unRegisterEvent) unRegisterEvent.remove()

  // 以声明式 RNN orientation 为唯一方向机制（不再用 didAppear 异步命令，那会导致「竖→横闪一下」）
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
