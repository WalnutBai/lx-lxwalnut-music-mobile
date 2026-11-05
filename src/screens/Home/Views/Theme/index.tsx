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
