import { memo, useRef, useState } from 'react'

import { ScrollView, StyleSheet, View } from 'react-native'

import StatusBar from '@/components/common/StatusBar'
import PluginManageHeaderActions from '@/components/PluginManageHeaderActions'
import PluginImportFab from '@/components/PluginImportFab'
import PluginInstallSheet, { type PluginInstallSheetType } from '@/components/PluginInstallSheet'
import SourceManage from '../Setting/settings/SourceManage'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'

import { backToEntityNav } from '@/screens/Home/Vertical/v3BackNav'
import { useI18n } from '@/lang'
import { getIconSize } from '@/utils/pixelRatio'
import useBottomInset from '@/hooks/useBottomInset'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'

const FAB_BOTTOM = 24

const CONTENT_BOTTOM = FAB_BOTTOM + 56 + 16

export default memo(({ onBack }: { onBack?: () => void } = {}) => {
  const t = useI18n()
  const bottomInset = useBottomInset()
  const bottomPlayerPadding = useBottomPlayerSafePadding()
  
  const handleBack = onBack ?? backToEntityNav
  const padding = getIconSize(15)
  const sheetRef = useRef<PluginInstallSheetType>(null)
  const [sheetVisible, setSheetVisible] = useState(false)

  return (
    <View style={styles.container}>
      <StatusBar />
      {}
      <PageTopBar
        title={t('my_page_section_plugin')}
        right={<PluginManageHeaderActions />}
        onBack={handleBack}
      />
      <ScrollView
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: padding,
          paddingTop: padding,
          
          paddingBottom: CONTENT_BOTTOM + bottomInset + bottomPlayerPadding,
        }}
      >
        <SourceManage />
      </ScrollView>
      <PluginImportFab
        bottom={FAB_BOTTOM + bottomInset + bottomPlayerPadding}
        onPress={() => sheetRef.current?.show()}
      />
      {}
      <PluginInstallSheet ref={sheetRef} />
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
})
