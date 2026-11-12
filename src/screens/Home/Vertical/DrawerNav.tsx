import { memo, useCallback } from 'react'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import { useStatusbarHeight, useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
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

import { openToolPage } from '@/core/toolOverlay'
import ImageBackground from '@/components/common/ImageBackground'
import { defaultHeaders } from '@/components/common/Image'
import { useWindowSize } from '@/utils/hooks'
import { getPageScale } from '@/utils/pixelRatio'
import { useSidebarFollowCustomTheme, useSurface } from '@/store/theme/hook'
import themeState from '@/store/theme/state'

import { DARK_MASK_COLOR } from '@/theme'
import { renderProbe } from '@/utils/drawerPerfProbe'
import useBottomInset from '@/hooks/useBottomInset'
import {
  NAV_GROUP_TITLE,
  SIDEBAR_FOOTER_SEQUENCE,
  sidebarMenuLabel,
  useSidebarNav,
  useSidebarToolRows,
} from '../sidebarNav'
import { SIDEBAR_ICON_SIZE, SidebarIcon } from '../sidebarIcon'

const renderIcon = (icon: string, color: string) => (
  <SidebarIcon icon={icon} size={Math.round(SIDEBAR_ICON_SIZE * getPageScale())} color={color} />
)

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
    // 卡片之间的缝 10 → 8（同一条"收紧间距"要求）
    marginBottom: 8,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardTitle: {
    // 分组标题上下留白也收一档（12/4 → 9/2），否则标题行本身就把节奏撑开
    paddingTop: 9,
    paddingBottom: 2,
    paddingHorizontal: 12,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  /*
    行高收紧（2026-11-05 用户："每个功能之间的间距太大，缩减"）：
    paddingV 15 → **10**，行高 50 → 40dp（图标 20 + 10×2）。
    40dp 是触摸下限，再小就难点准了，所以只压到这一档。
  */
  menuItem: {
    flexDirection: 'row',
    paddingTop: 10,
    paddingBottom: 10,
    paddingLeft: 12,
    paddingRight: 12,
    alignItems: 'center',
  },
  iconContent: {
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
      <View style={styles.iconContent}>{renderIcon(icon, fontColor)}</View>
      {label ? (
        <Text style={styles.text} size={14} color={fontColor} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
    </TouchableOpacity>
  )
}

const handleWebVisualizerPress = () => {
  
  
  navigations.pushVisualizerScreen(
    commonState.componentIds[commonState.componentIds.length - 1]?.id!
  )
}

const ToolsRows = memo(
  ({ items, onPress }: { items: (typeof NAV_MENUS)[number][]; onPress: (id: IdType) => void }) => {
    const t = useI18n()
    const toolRows = useSidebarToolRows()

    return (
      <>
        {toolRows.map((row) => {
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

  /*
    Debug panel gesture: hold for 10s instead of five taps inside 2s.
    `delayLongPress` is cancelled by lifting the finger or leaving `pressRetentionOffset`.
  */
  return (
    <View style={{ paddingTop: statusBarHeight }}>
      <TouchableOpacity
        style={styles.header}
        onLongPress={openDebugPanel}
        delayLongPress={10000}
        activeOpacity={1}
      >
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
      // Drawer shows the short label; the page title keeps its i18n key
      if (id === 'nav_local_music') return '本地'
      return t(sidebarMenuLabel(id))
    }

    return (
      <TouchableOpacity
        style={styles.menuItem}
        activeOpacity={1}
        onPress={() => {
          onPress(id)
        }}
      >
        <View style={styles.iconContent}>{renderIcon(icon, fontColor)}</View>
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
  const listPaddingBottom = bottomInset + 6
  const applyGlobalBackground = useSidebarFollowCustomTheme()
  const isAutoTheme = useSettingValue('common.isAutoTheme')
  const isDarkThemeSetting = useSettingValue('common.isDarkTheme')
  const isDarkMode = isAutoTheme ? themeState.shouldUseDarkColors : isDarkThemeSetting
  const surface = useSurface()
  const showExitBtn = useSettingValue('common.showExitBtn')
  const showSidebarFooter = useSettingValue('common.showSidebarFooter')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  /*
    2026-11-07：「侧边栏渲染档位」（标准 / 流畅优先）整块功能废弃 ——
    设置项、文案、设置键、类型、搜索索引都已删除，这里不再读 `common.sidebarPerf`，
    侧边栏固定按主题设定完整渲染（原「标准」档）。
  */
  const blur = theme['bg-blur'] ?? 0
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
  
  const sidebarBgSource =
    typeof globalBg === 'string' ? { uri: globalBg, headers: defaultHeaders } : globalBg
  const staticBgSource = sidebarBgSource
  const showSidebarBg = Boolean(staticBgSource)
  /*
    内置图（`require()` 进来的主题壁纸，如月里嫦娥那张）= number；
    用户导入的背景 / 动态封面 = 字符串路径或 uri 对象。
    两者在 `PageContent` 里走**不同分支**，侧栏之前一律按"外部图"画，所以糊成一片。
  */
  const isPresetBg = typeof globalBg === 'number'
  /*
    2026-11-10 「默认主题没有导入图片，侧栏却是一块高模糊的大暗色」。
    根因：侧栏直接拿 `bg-image` 铺图 + 套主题模糊（自带主题现在是 30），
    而**页面**对「主题内置图」是另一套处理：不模糊，改用一层
    `c-content-background` 蒙版把它压平（`opacity = 1 - 背景图不透明度`）。
    侧栏漏了这层蒙版，于是同一张内置图在页面里几乎看不见，在侧栏却糊成一片暗色。

    这里完全照抄页面的判定：
      · 内置图（number/require）→ 不模糊 + 蒙版压平
      · 外部图（文件/URL）      → 按主题透明度 + 模糊
  */


  const handlePress = useCallback((id: IdType) => {
    if (__DEV__) console.log(`[Drawer] press id=${id}`)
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
      if (__DEV__) console.log(`[Drawer] openToolPage ${toolKey}`)
      global.app_event.changeMenuVisible(false)
      openToolPage(toolKey)
      return
    }
    const targetId =
      id === 'nav_my_playlist'
        ? getLastOnlinePlaylistNavId()
        : id === 'nav_onedrive'
          ? getLastDriveNavId()
          : id
    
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

  /*
    Bug 来源（2026-11-10）：这一行之前被我改成了 `surface.card`（不透明卡面），
    于是「发现 / 音乐库 / 工具」这三张卡从半透明玻璃纱变成了实色板。

    用户要求：侧栏卡片 = **歌单里每首歌那张卡片同款**（半透明玻璃纱），
    所以改回 `surface.surface`（壁纸档 40% 玻璃纱 / 纯色档主题实色面）。
  */
  const cardStyle = {
    backgroundColor: surface.surface,
    borderColor: surface.border,
  }

  return (
    <View
      style={{
        ...styles.container,
        /*
          2026-11-10 恢复：**自定义主题的背景图要延伸进侧栏**。
          之前为了让卡片不再"透"，我把整块壁纸删了，结果自定义背景在侧栏里消失了。
          正确做法是：底板照旧画（根底 → 页面底 → 壁纸），
          只让**卡片**保持不透明（`surface.card`），壁纸只在卡片之间的缝里可见。
        */
        backgroundColor: theme['c-root-background'],
      }}
    >
      {/* 页面底那层（与普通页面同序） */}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: theme['c-content-background'] }]}
      />
      {/*
        壁纸层 —— 与 `PageContent` **同一套分支**：
          · 内置图（月里嫦娥那张）：不模糊，用 `c-content-background` 整层压平
            （主界面看到的"纯白带点花纹"就是这层，`opacity = 1 - 背景图不透明度`）
          · 外部图（导入的背景 / 动态封面）：主题透明度 + 主题模糊
      */}
      {showSidebarBg && !isPresetBg ? (
        <ImageBackground
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          source={staticBgSource}
          resizeMode="cover"
          blurRadius={blur}
        >
          {/* 与页面逐行一致：不透明度靠这层内容底压，而不是压图片本身 */}
          <View
            style={{
              flex: 1,
              backgroundColor: theme['c-content-background'],
              opacity: 1 - picOpacity / 100,
            }}
          />
        </ImageBackground>
      ) : null}
      {/* 暗色蒙版只压在"外部图"上：内置图那支已经由上面的蒙版压平，再压一次就是死黑 */}
      {isDarkMode && !isPresetBg ? (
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
        {showSidebarFooter ? (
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
        ) : null}
      </ScrollView>
    </View>
  )
})
