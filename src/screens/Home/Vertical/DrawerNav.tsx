import { memo, useRef, useCallback, useEffect } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { Icon } from '@/components/common/Icon'
import { SvgIcon } from '@/components/common/SvgIcon'
import { confirmDialog, createStyle, exitApp as backHome } from '@/utils/tools'
import { NAV_MENUS } from '@/config/constant'
import type { InitState } from '@/store/common/state'
import {
  exitApp,
  getLastDriveNavId,
  getLastOnlinePlaylistNavId,
  setNavActiveId,
} from '@/core/common'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { Navigation } from 'react-native-navigation'
import { DEBUG_PANEL_SCREEN } from '@/navigation/screenNames'
import commonState from '@/store/common/state'
import { navigations } from '@/navigation'
// 工具页覆盖层：不动抽屉、不动 pager，只压在上面
import { openToolPage } from '@/core/toolOverlay'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import { getIconSize } from '@/utils/pixelRatio'
import { useSidebarFollowCustomTheme, useSurface } from '@/store/theme/hook'
import themeState from '@/store/theme/state'
// 暗色蒙版色值：与页面 `PageContent` / 主题编辑器共用同一个常量
import { DARK_MASK_COLOR } from '@/theme'
import { renderProbe } from '@/utils/drawerPerfProbe'
import useBottomInset from '@/hooks/useBottomInset'
import {
  NAV_GROUP_TITLE,
  SIDEBAR_FOOTER_SEQUENCE,
  SIDEBAR_TOOL_ROWS,
  useSidebarNav,
} from '../sidebarNav'

const FONT_GLYPH_ICON_SCALE = 1

const renderIcon = (icon: string, size: number, color: string) => {
  if (icon.startsWith('svg:')) {
    return <SvgIcon name={icon.slice(4)} rawSize={getIconSize(size)} color={color} />
  }
  return (
    <Icon
      name={icon}
      rawSize={Math.round(getIconSize(size) * FONT_GLYPH_ICON_SCALE)}
      color={color}
    />
  )
}

const useDrawerRowColor = () => {
  const theme = useTheme()
  return theme['c-font']
}

const styles = createStyle({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 16,
    paddingBottom: 14,
    paddingHorizontal: 18,
  },
  brandRule: {
    width: 16,
    height: 3,
    borderRadius: 2,
    marginBottom: 10,
  },
  headerTitle: {
    fontWeight: '700',
  },
  headerCaption: {
    marginTop: 4,
    letterSpacing: 1,
  },
  menus: {
    flex: 1,
  },
  card: {
    marginHorizontal: 14,
    marginBottom: 10,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardTitle: {
    paddingTop: 12,
    paddingBottom: 4,
    paddingHorizontal: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  menuItem: {
    flexDirection: 'row',
    paddingTop: 15,
    paddingBottom: 15,
    paddingLeft: 12,
    paddingRight: 12,
    alignItems: 'center',
  },
  iconContent: {
    width: 22,
    alignItems: 'center',
  },
  text: {
    flex: 1,
    marginLeft: 12,
  },
})

const ActionRow = ({
  icon,
  label,
  onPress,
}: {
  icon: string
  label?: string
  onPress: () => void
}) => {
  const fontColor = useDrawerRowColor()

  return (
    <TouchableOpacity style={styles.menuItem} activeOpacity={1} onPress={onPress}>
      <View style={styles.iconContent}>{renderIcon(icon, 18, fontColor)}</View>
      {label ? (
        <Text style={styles.text} size={14} color={fontColor} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </TouchableOpacity>
  )
}

const handleWebVisualizerPress = () => {
  // 「工具」组：抽屉保持展开（与其它工具条目一致），可视化是 push 出去的全屏页，
  // 返回后抽屉仍在。
  navigations.pushVisualizerScreen(
    commonState.componentIds[commonState.componentIds.length - 1]?.id!
  )
}

const ToolsRows = memo(
  ({ items, onPress }: { items: (typeof NAV_MENUS)[number][]; onPress: (id: IdType) => void }) => {
    const t = useI18n()

    return (
      <>
        {SIDEBAR_TOOL_ROWS.map((row) => {
          switch (row.id) {
            case 'visualizer':
              return (
                <ActionRow
                  key={row.id}
                  icon={row.icon!}
                  label={t('nav_web_visualizer')}
                  onPress={handleWebVisualizerPress}
                />
              )
            /*
            下载管理：2026-11-03 起是**导航页**（`nav_download`），走下面的 default 分支渲染成普通菜单行，
            不再用 ActionRow push 那个蒙版屏 —— 用户要求「和插件管理同样的独立页面」。
          */
            default: {
              const menu = items.find((item) => item.id === row.id)
              return menu ? (
                <MenuItem key={row.id} id={menu.id} icon={menu.icon} onPress={onPress} />
              ) : null
            }
          }
        })}
      </>
    )
  }
)

const Header = memo(() => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const clickCount = useRef(0)
  const clickTimer = useRef<NodeJS.Timeout | null>(null)

  const openDebugPanel = () => {
    const componentId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (componentId) {
      void Navigation.push(componentId, {
        component: {
          name: DEBUG_PANEL_SCREEN,
          options: {
            topBar: { visible: false },
            statusBar: { drawBehind: true, visible: true },
          },
        },
      })
    }
    global.app_event.changeMenuVisible(false)
  }

  const handlePress = () => {
    clickCount.current++

    if (clickTimer.current) {
      clearTimeout(clickTimer.current)
    }

    if (clickCount.current >= 5) {
      clickCount.current = 0
      openDebugPanel()
    } else {
      clickTimer.current = setTimeout(() => {
        clickCount.current = 0
      }, 2000)
    }
  }

  useEffect(() => {
    return () => {
      if (clickTimer.current) {
        clearTimeout(clickTimer.current)
      }
    }
  }, [])

  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <TouchableOpacity style={styles.header} onPress={handlePress} activeOpacity={1}>
        <View style={[styles.brandRule, { backgroundColor: theme['c-primary-font'] }]} />
        <Text style={styles.headerTitle} size={20} color={theme['c-font']}>
          LX-X Music
        </Text>
        <Text style={[styles.headerCaption]} size={9} color={theme['c-font-label']}>
          LIBRARY / PLAYER
        </Text>
      </TouchableOpacity>
    </View>
  )
})

type IdType = InitState['navActiveId'] | 'nav_exit' | 'back_home'

const MenuItem = memo(
  ({ id, icon, onPress }: { id: IdType; icon: string; onPress: (id: IdType) => void }) => {
    const t = useI18n()
    const fontColor = useDrawerRowColor()

    const getMenuLabel = () => {
      if (id === 'nav_my_playlist') return '我的'
      if (id === 'nav_love') return '首页'
      if (id === 'nav_top') return '榜单'
      if (id === 'nav_onedrive') return '云盘'
      return t(id)
    }

    return (
      <TouchableOpacity
        style={styles.menuItem}
        activeOpacity={1}
        onPress={() => {
          onPress(id)
        }}
      >
        <View style={styles.iconContent}>{renderIcon(icon, 18, fontColor)}</View>
        <Text style={styles.text} size={14} color={fontColor}>
          {getMenuLabel()}
        </Text>
      </TouchableOpacity>
    )
  }
)

export default memo(() => {
  renderProbe('drawer-root')
  const t = useI18n()
  const theme = useTheme()
  const windowSize = useWindowSize()
  const bottomInset = useBottomInset()
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')
  const listPaddingBottom = (isFixedBottomPlayer ? 0 : bottomInset) + 6
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  /*
    暗色模式：蒙版常驻（2026-11-03 用户要求删掉开关）。
    判据与 `getTheme()` 同源；这里**不用**新导出的 hook —— Metro 增量缓存留着旧模块时
    新导出会是 `undefined`，直接红屏（理由同 `PageContent` 里那段注释）。
  */
  const isAutoTheme = useSettingValue('common.isAutoTheme')
  const isDarkThemeSetting = useSettingValue('common.isDarkTheme')
  const isDarkMode = isAutoTheme ? themeState.shouldUseDarkColors : isDarkThemeSetting
  const surface = useSurface()
  const showExitBtn = useSettingValue('common.showExitBtn')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const blur = theme['bg-blur']
  const picOpacity = theme['bg-opacity']

  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const isLandscape = windowSize.width > windowSize.height
  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg
  const globalBg =
    customBgPicPath || (isDynamicBg && dynamicBgGlobal ? dynamicPic : null) || themeBg
  // 不再受 `applyGlobalBackground`（自定义主题才显示壁纸）限制：页面有什么图，侧栏就用什么图
  const sidebarBgSource =
    typeof globalBg === 'string' ? { uri: globalBg, headers: defaultHeaders } : globalBg
  /*
    2026-11-03：「主题模糊渐变」已删除（模糊度 / 透明度统一跟随主题），
    侧栏只剩一条链：**和普通页面同一份图 + 同一个透明度 + 同一个模糊**。
  */
  const staticBgSource = sidebarBgSource
  const showSidebarBg = Boolean(staticBgSource)
  /*
    用户 2026-11-03 要求：展开侧栏时把**实际生效的参数**打出来，便于核对"模糊/透明度到底读到了什么"。
    看 logcat/GUI 控制台过滤 `[侧栏背景]` 即可。
  */
  console.log('[侧栏背景]', {
    图源类型:
      typeof globalBg === 'number'
        ? '预设主题内置图(require)'
        : typeof globalBg === 'string'
          ? '用户图/主题图(uri)'
          : '无',
    透明度: picOpacity,
    模糊: blur,
    高斯分支: '已移除(2026-11-03 删除主题模糊渐变)',
    页面底: theme['c-content-background'],
    窗口底: theme['c-root-background'],
    显示背景: showSidebarBg,
    暗色蒙版: isDarkMode ? '常驻(暗色模式)' : '关(亮色模式)',
  })

  const handlePress = useCallback((id: IdType) => {
    switch (id) {
      case 'nav_exit':
        void confirmDialog({
          message: global.i18n.t('exit_app_tip'),
          confirmButtonText: global.i18n.t('list_remove_tip_button'),
        }).then((isExit) => {
          if (!isExit) return
          exitApp('Exit Btn')
        })
        return
      case 'back_home':
        backHome()
        return
    }
    /*
      ⚠️ 这里**不再动抽屉**（2026-11-03）：

      抽屉的收起由「整块推走」的位移动画负责 —— `Main.tsx` 切页时把
      「侧栏 + 当前页」作为一整块向左平移一屏，落定时再调
      `closeDrawerInstant()` 把状态瞬间置为关闭（见 `homePageTransition.ts`）。

      所以这里**不能**再调 `changeMenuVisible(false)`：那会额外跑一遍抽屉自己的
      滑出动画，和整块位移叠在一起，看起来像抽屉被甩出去。
    */
    /*
      工具页改成**栈式进入**（2026-11-03，参考 MusicFree 的 Drawer + Stack）：
      push 一个独立 screen，而不是在首页 pager 里翻页 —— 这样返回是 pop（带反向转场与系统侧滑），
      底层页面和抽屉状态都不受影响。
      目前只接了「插件管理」，验证通过后其余工具页一起挪。
    */
    /*
      工具页 = **盖在实体页和侧边栏之上的一层**（2026-11-03 用户定稿）：
      打开时不切 pager、**不关抽屉** —— 下面的界面焊死在原地，
      工具页只是压在上面；关闭时那一层滑走，露出原样的界面。
    */
    const toolKey =
      id === 'nav_plugin_manage'
        ? 'plugin'
        : id === 'nav_theme'
          ? 'theme'
          : id === 'nav_download'
            ? 'download'
            : id === 'nav_xiaoai'
              ? 'xiaoai'
              : id === 'nav_setting'
                ? 'setting'
                : null
    if (toolKey) {
      openToolPage(toolKey)
      return
    }
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id
    /*
      点的就是当前页：不会发生切页位移，也就没有"落定"可等 ——
      直接让抽屉自己收起来，否则侧栏会一直敞着。
    */
    if (targetId === commonState.navActiveId) {
      global.app_event.changeMenuVisible(false)
      return
    }
    // Timing origin: everything between this tap and the transition actually moving.
    ;(global as any).__navTapAt = performance.now()
    /*
      Ask the pager for the transition before touching `navActiveId`: that setter
      broadcasts synchronously and costs 146-179ms before the animation can start.
    */
    const handled = (global as any).__homeNavIntent?.(targetId) === true
    if (!handled) setNavActiveId(targetId as InitState['navActiveId'])
  }, [])

  const { groups: navGroups } = useSidebarNav()

  const cardStyle = {
    // 侧栏 = **半透明玻璃纱**（原本的样子，别再改成不透明卡面）
    backgroundColor: surface.surface,
    borderColor: surface.border,
  }

  return (
    <View
      style={{
        ...styles.container,
        /*
          ⚠️ 2026-11-03 用户：「侧边栏和编辑主题的预览完全不同步」。
          原来这里用 `c-page-base`（根底 + 内容底**压实**后的实色，本例 = 接近纯黑），
          而正常页面是「窗口底 `c-root-background` → 页面底 `c-content-background`（半透明）
          → 背景图」。同一个 30% 的图，压在纯黑上几乎看不见，压在页面底上就正常 ——
          所以侧栏永远比页面暗一大截。
          这里改成**和页面逐层同源**：根底 → 页面底 → 图 × 透明度。
        */
        backgroundColor: theme['c-root-background'],
      }}
    >
      {/* 页面底那层（半透明，和 `PageContent` 的第二层同色同序） */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
      />
      {showSidebarBg ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: picOpacity / 100 }]}>
          {/*
            ⚠️ 2026-11-03 用户：「侧边栏这模糊是哪来的？」——
            是 `DrawerGaussianBg`（真高斯，内部固定 28dp 半径）这一支。
            它只在 `theme.gradientBg`（主题模糊渐变）开着时启用，而且**不吃主题的模糊度**，
            所以侧栏永远是一坨重糊，而页面（走 `PageBackground` + `blurRadius`) 是 7。
            现在侧栏和页面用**同一条链**：一张图 + `blurRadius = 主题模糊度`。
          */}
          {staticBgSource ? (
            <ImageBackground
              style={StyleSheet.absoluteFill}
              source={staticBgSource}
              resizeMode="cover"
              blurRadius={blur}
            />
          ) : null}
        </View>
      ) : null}
      {/*
        暗色模式常驻蒙版（2026-11-03 用户要求「删掉开关、暗色就永久生效」）。
        侧栏与页面用**同一层、同一色**（`DARK_MASK_COLOR`），否则侧栏会比页面亮一档，
        又是「侧栏和页面对不上」。
      */}
      {isDarkMode ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: DARK_MASK_COLOR }]}
        />
      ) : null}
      <Header />
      <ScrollView
        style={styles.menus}
        contentContainerStyle={{ paddingBottom: listPaddingBottom }}
        showsVerticalScrollIndicator={false}
      >
        {navGroups.map(({ key, items }) => (
          <View key={key} style={[styles.card, cardStyle]}>
            <Text style={styles.cardTitle} size={12} color={theme['c-font']}>
              {t(NAV_GROUP_TITLE[key])}
            </Text>
            {key === 'tools' ? (
              <ToolsRows items={items} onPress={handlePress} />
            ) : (
              items.map((menu) => (
                <MenuItem key={menu.id} id={menu.id} icon={menu.icon} onPress={handlePress} />
              ))
            )}
          </View>
        ))}
        <View style={[styles.card, cardStyle]}>
          {SIDEBAR_FOOTER_SEQUENCE.map((row) =>
            row.id === 'nav_exit' ? (
              showExitBtn ? (
                <ActionRow
                  key={row.id}
                  icon={row.icon}
                  label={t('nav_exit')}
                  onPress={() => handlePress('nav_exit')}
                />
              ) : null
            ) : (
              <ActionRow
                key={row.id}
                icon={row.icon}
                label={t('back_home')}
                onPress={() => handlePress(row.id)}
              />
            )
          )}
        </View>
      </ScrollView>
    </View>
  )
})
