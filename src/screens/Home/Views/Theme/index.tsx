import { memo } from 'react'

import { ScrollView, StyleSheet, View } from 'react-native'

import StatusBar from '@/components/common/StatusBar'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import ThemeScreen from '@/screens/Home/Views/Setting/settings/ThemeScreen'
import { useI18n } from '@/lang'
import { getIconSize } from '@/utils/pixelRatio'

/**
 * 「主题管理」独立页（2026-11-02 用户要求：从设置页整组移出，做成和「插件管理」一样的
 * 侧栏独立界面，入口紧跟在「插件管理」下面）。
 *
 * 结构照 `Views/PluginManage/index.tsx` 这个既有范式：
 * `StatusBar` + `PageTopBar`（未传 onBack → 顶栏是抽屉按钮，不占返回栈）+ 自己的 `ScrollView`。
 * 内容**直接复用**设置页的 `ThemeScreen`（主题、背景、桌面歌词…），不复制一份实现。
 *
 * ⚠️ 必须把 `nav_theme` 加进 `Vertical/Horizontal` 两处 Header 的 `isOwnHeaderPage`，
 * 否则 pager 外层 Header 会和这里的 PageTopBar 叠成两层。
 */
export default memo(() => {
  const t = useI18n()
  const padding = getIconSize(15)

  return (
    <View style={styles.container}>
      <StatusBar />
      <PageTopBar title={t('nav_theme')} />
      <ScrollView
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: padding,
          paddingTop: padding,
          paddingBottom: padding * 3,
        }}
      >
        <ThemeScreen />
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
})
