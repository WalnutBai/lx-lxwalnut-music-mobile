import { memo } from 'react'

import { ScrollView, StyleSheet, View } from 'react-native'

import StatusBar from '@/components/common/StatusBar'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
import { backToEntityNav } from '@/screens/Home/Vertical/v3BackNav'
import ThemeScreen from '@/screens/Home/Views/Setting/settings/ThemeScreen'
import {
  SectionDefaultExpandedContext,
  SectionFlatContext,
} from '@/screens/Home/Views/Setting/components/Section'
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
export default memo(({ onBack }: { onBack?: () => void } = {}) => {
  const t = useI18n()
  // screen 里由宿主传 pop；pager 里回上一个实体页
  const handleBack = onBack ?? backToEntityNav
  const padding = getIconSize(15)

  return (
    <View style={styles.container}>
      <StatusBar />
      {/* 工具页：左上角是返回（回上一个实体页），不是抽屉汉堡 */}
      <PageTopBar title={t('nav_theme')} onBack={handleBack} />
      <ScrollView
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: padding,
          paddingTop: padding,
          paddingBottom: padding * 3,
        }}
      >
        {/*
          2026-11-03 用户：「把主题管理界面的背景容器彻底删除，内容平铺在整个界面里」
          （对齐上游「插件设置」那种版式）。
          `SectionFlatContext` = 平铺模式：分组不再画圆角卡片面，标题与各行直接铺在页面上；
          设置页没提供这个 Provider，仍保留卡片。
        */}
        <SectionFlatContext.Provider value={true}>
          {/* 分组默认展开：每次进主题管理都是展开状态，不吃上次的折叠记忆 */}
          <SectionDefaultExpandedContext.Provider value={true}>
            <ThemeScreen />
          </SectionDefaultExpandedContext.Provider>
        </SectionFlatContext.Provider>
      </ScrollView>
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
})
