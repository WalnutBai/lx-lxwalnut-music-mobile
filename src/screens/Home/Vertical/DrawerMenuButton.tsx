/**
 * 侧边栏（抽屉）的显式入口按钮 —— 汉堡。
 *
 * 为什么需要：样式三的「音乐库」「搜索」两页已整页换成样式四的页面（`MyPage` / `SearchPage`），
 * 这两页都自带标题行，共用顶栏必须整条让位（`Vertical/Header.tsx`），顶栏那颗汉堡随之消失，
 * 抽屉就只剩「从屏幕边缘滑出」一条路。用户 2026-10-30 要求补一颗显式按钮。
 *
 * 组件自己判定该不该出现，调用方直接 `<DrawerMenuButton />` 即可：
 * - 样式四（`isDockLayout`）：双 Dock 壳根本不挂 `DrawerLayoutFixed`（`Content.tsx` 该分支），
 *   `changeMenuVisible` 没有接收者，画出来就是「点了没反应」；
 * - 横屏：常驻 `Aside` 侧栏，导航本来就在，不需要。
 *
 * 尺寸取 18，与共用顶栏那颗汉堡（`Vertical/Header.tsx:146` `size={18}`）一致 ——
 * 曾用 22，比顶栏明显大一号，用户 2026-10-30 指出「和其他界面的按钮不一样，太大了」。
 */
import { memo } from 'react'
import { TouchableOpacity } from 'react-native'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useHorizontalMode } from '@/utils/hooks'
import { createStyle } from '@/utils/tools'
import { Icon } from '@/components/common/Icon'
import { isDockLayout } from './uiLayout'

export default memo(() => {
  const theme = useTheme()
  const uiLayout = useSettingValue('list.uiLayout')
  const isHorizontalMode = useHorizontalMode()
  if (isDockLayout(uiLayout) || isHorizontalMode) return null

  return (
    <TouchableOpacity
      style={styles.btn}
      activeOpacity={0.6}
      onPress={() => global.app_event.changeMenuVisible(true)}
      accessibilityRole="button"
      accessibilityLabel="打开菜单"
    >
      <Icon name="menu" size={18} color={theme['c-font']} />
    </TouchableOpacity>
  )
})

const styles = createStyle({
  btn: {
    padding: 7,
    // 抵消 padding：标题左缘位置与「没有这颗按钮时」逐像素一致，图标正好落在原来的左留白里
    marginLeft: -7,
    marginRight: 2,
  },
})
