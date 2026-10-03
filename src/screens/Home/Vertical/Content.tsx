import { useEffect, useRef } from 'react'
// import { getWindowSise, onDimensionChange } from '@/utils/tools'
import DrawerNav from './DrawerNav'
import Header from './Header'
import Main from './Main'
import { useSettingValue } from '@/store/setting/hook'
import { useSettingDetailTitle, useHideHomeHeader } from '@/store/common/hook'
import { COMPONENT_IDS } from '@/config/constant'
import DrawerLayoutFixed, {
  type DrawerLayoutFixedType,
} from '@/components/common/DrawerLayoutFixed'
import { scaleSizeW } from '@/utils/pixelRatio'
import { LIQUID_GLASS_SOURCE_ID } from '@/components/player/PlayerBar/LiquidGlass'

const MAX_WIDTH = scaleSizeW(300)
// ⚠️ 模块加载即求值：此时 pixelRatio 的 scale 依赖的窗口尺寸可能还没就绪，
// 若为 0/NaN 则抽屉「最大宽度」限制实际会被绕过（回退到屏幕宽）。改这里务必先确认窗口尺寸已就绪。

const Content = ({ floatingPlayerSlot }: { floatingPlayerSlot?: React.ReactNode }) => {
  const drawer = useRef<DrawerLayoutFixedType>(null)
  const drawerLayoutPosition = useSettingValue('common.drawerLayoutPosition')
  const settingDetailTitle = useSettingDetailTitle()
  // 有整屏覆盖的子页面（歌单详情等）打开时抽屉必须一起锁死（竖屏详情页是铺满全屏的）：
  // 覆盖层只是 DrawerLayoutFixed 的 children，抽屉在它外面，不锁就能从边缘拉出来，
  // 页面看起来就不独立（歌手详情页是原生推栈的独立屏幕，天然不存在这个问题）。
  const isFullscreenDetail = useHideHomeHeader()

  useEffect(() => {
    const changeVisible = (visible: boolean) => {
      if (visible) {
        drawer.current?.openDrawer()
      } else {
        drawer.current?.closeDrawer()
      }
    }

    global.app_event.on('changeMenuVisible', changeVisible)

    return () => {
      global.app_event.off('changeMenuVisible', changeVisible)
    }
  }, [])

  const navigationView = () => <DrawerNav />
  // console.log('render drawer content')

  return (
    <DrawerLayoutFixed
      ref={drawer}
      widthPercentage={0.7}
      widthPercentageMax={MAX_WIDTH}
      visibleNavNames={[COMPONENT_IDS.home]}
      // drawerWidth={width}
      drawerPosition={drawerLayoutPosition}
      drawerLockMode={settingDetailTitle || isFullscreenDetail ? 'locked-closed' : undefined}
      renderNavigationView={navigationView}
      // 折射源：只含内容（含 Header/Main），抽屉与悬浮播放栏都在源之外
      sourceNativeId={LIQUID_GLASS_SOURCE_ID}
      overlayContent={floatingPlayerSlot}
    >
      <Header />
      <Main />
      {/* <View style={styles.container}>
      </View> */}
    </DrawerLayoutFixed>
  )
}

// const styles = createStyle({
//   container: {
//     flex: 1,
//   },
// })

export default Content
