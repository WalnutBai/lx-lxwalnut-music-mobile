import { memo, useRef, useState } from 'react'

import { ScrollView, StyleSheet, View } from 'react-native'

import StatusBar from '@/components/common/StatusBar'
import PluginManageHeaderActions from '@/components/PluginManageHeaderActions'
import PluginImportFab from '@/components/PluginImportFab'
import PluginInstallSheet, { type PluginInstallSheetType } from '@/components/PluginInstallSheet'
import SourceManage from '../Setting/settings/SourceManage'
import PageTopBar from '@/screens/Home/Vertical/PageTopBar'
// 工具页左上角必须是「返回」（回上一个实体页），不能是抽屉汉堡
import { backToEntityNav } from '@/screens/Home/Vertical/v3BackNav'
import { useI18n } from '@/lang'
import { getIconSize } from '@/utils/pixelRatio'

/**
 * 「添加插件」悬浮按钮距屏幕底部的**固定**距离（2026-11-02 用户要求写死）。
 *
 * 原来这里是 `useBottomPlayerSafePadding() + 16`：本页属于「不显示底部播放器」的界面，
 * 播放器一隐藏留白归零，按钮就跟着往下滑 —— 用户明确要求不再联动。
 * 数值按视觉给：24dp 足够离开底部手势条，又不至于悬得太高。
 */
const FAB_BOTTOM = 24
/** 列表底部留白：按钮 56 高 + 底部固定距离 + 16 余量，保证最后一张卡不被按钮压住 */
const CONTENT_BOTTOM = FAB_BOTTOM + 56 + 16

export default memo(({ onBack }: { onBack?: () => void } = {}) => {
  const t = useI18n()
  // 作为独立 screen（RNN push）时由宿主传入 pop；仍在首页 pager 里时回实体页
  const handleBack = onBack ?? backToEntityNav
  const padding = getIconSize(15)
  const sheetRef = useRef<PluginInstallSheetType>(null)
  const [sheetVisible, setSheetVisible] = useState(false)

  return (
    <View style={styles.container}>
      <StatusBar />
      {/* 显式传返回：不依赖 `navActiveId` 的运行时判断（那套一旦判错就退成汉堡） */}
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
          // 固定留白，不再吃 `bottomSafePadding`（见文件顶部 `CONTENT_BOTTOM` 的说明）
          paddingBottom: CONTENT_BOTTOM,
        }}
      >
        <SourceManage />
      </ScrollView>
      <PluginImportFab
        bottom={FAB_BOTTOM}
        hidden={sheetVisible}
        onPress={() => sheetRef.current?.show()}
      />
      {/*
        安装面板必须挂在**页面根**、且排在最后（页内覆盖层，绝对铺满 → 在最上层）。
        它刻意不用 RN Modal：Modal 是独立 Dialog，键盘弹出时不一定 resize，
        面板会被输入法整个盖住（用户：「我在输入时完全是盲输」）。
      */}
      <PluginInstallSheet ref={sheetRef} onVisibleChange={setSheetVisible} />
    </View>
  )
})

const styles = StyleSheet.create({
  container: { flex: 1 },
})
