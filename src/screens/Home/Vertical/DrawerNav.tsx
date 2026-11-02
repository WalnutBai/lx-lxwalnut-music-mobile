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
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import { getIconSize } from '@/utils/pixelRatio'
import { useSidebarFollowCustomTheme, useSurface } from '@/store/theme/hook'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'
import { useDrawerTransitioning } from '@/components/common/drawerTransition'
import { renderProbe } from '@/utils/drawerPerfProbe'
import useBottomInset from '@/hooks/useBottomInset'
import { useThemeGradientBg } from '@/utils/hooks/useThemeGradientBg'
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
  global.app_event.changeMenuVisible(false)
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

const DrawerGaussianBg = memo(
  ({ pic, blur, forceRenderScript }: { pic: string; blur: number; forceRenderScript: boolean }) => {
    const transitioning = useDrawerTransitioning()
    return (
      <GradientBackground
        instanceId="drawer-nav"
        pic={pic}
        blur={blur}
        trueGaussian
        freezeBlur={transitioning}
        forceRenderScript={forceRenderScript}
      />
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
  const surface = useSurface()
  const showExitBtn = useSettingValue('common.showExitBtn')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const blur = theme['bg-blur']
  const picOpacity = theme['bg-opacity']
  const forceRenderScript = useSettingValue('playDetail.forceRenderScript')

  const isDynamicBg = useSettingValue('theme.dynamicBg')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const useGradient =
    bgStyle === 'trueGaussianGradient' &&
    isDynamicBg &&
    dynamicBgGlobal &&
    typeof dynamicPic === 'string'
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
  const themeGradientPic = useThemeGradientBg()
  /*
    ⚠️ 2026-11-03 用户：「侧栏和页面还是不一样」。
    原来这里有一道 `applyGlobalBackground`（"只有自定义主题才在侧栏显示壁纸"）的闸门：
    预设主题（月里嫦娥 / 木叶之村…）在页面里是有壁纸的，但侧栏被判成"净纸面"，
    于是侧栏是一块纯色、页面是壁纸 —— 两者当然对不上。
    现在取消这道闸门：**页面有壁纸，侧栏就有壁纸**，用同一份图、同一个透明度与模糊。
  */
  const themeGradientEnabled = !!themeGradientPic
  const gaussianPic =
    useGradient && typeof dynamicPic === 'string'
      ? dynamicPic
      : themeGradientEnabled && themeGradientPic
        ? themeGradientPic
        : null
  const staticBgSource = sidebarBgSource
  const showSidebarBg = Boolean(gaussianPic) || Boolean(staticBgSource)
  /*
    用户 2026-11-03 要求：展开侧栏时把**实际生效的参数**打出来，便于核对"模糊/透明度到底读到了什么"。
    看 logcat/GUI 控制台过滤 `[侧栏背景]` 即可。
  */
  console.log('[侧栏背景]', {
    图源类型: typeof globalBg === 'number' ? '预设主题内置图(require)' : typeof globalBg === 'string' ? '用户图/主题图(uri)' : '无',
    透明度: picOpacity,
    模糊: blur,
    高斯分支: gaussianPic ? '有(主题模糊渐变)' : '无',
    页面底: theme['c-content-background'],
    窗口底: theme['c-root-background'],
    显示背景: showSidebarBg,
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
    global.app_event.changeMenuVisible(false)
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id
    setNavActiveId(targetId as InitState['navActiveId'])
  }, [])

  const { groups: navGroups } = useSidebarNav()

  const cardStyle = {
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
