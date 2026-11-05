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
  
  const handleBack = onBack ?? backToEntityNav
  const padding = getIconSize(15)

  return (
    <View style={styles.container}>
      <StatusBar />
      {}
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
          {}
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
