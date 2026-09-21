import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle, toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useSidebarFollowCustomTheme, useTheme } from '@/store/theme/hook'

/**
 * 主题模糊渐变：用**当前主题的背景图**走播放详情页那条「真高斯模糊 + 上下渐变蒙版」链，
 * 作为全局背景（首页 / 列表 / 侧栏 / 更多操作栏 / 播放列表 / 播放详情设置面板）。
 *
 * ⚠️ 与「动态背景应用到全局」（`theme.dynamicBgGlobal`）**互斥**：后者用当前歌曲封面、
 * 前者用主题背景图，两者都是全屏背景，同时开只会互相打架。所以打开这里会顺带关掉它，
 * 反向同理（见 `IsDynamicBgGlobal.tsx`）。
 */
export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('theme.gradientBg')
  const theme = useTheme()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  // 与 useThemeGradientBg 同一口径：内置主题一律不生效
  const isCustomTheme = useSidebarFollowCustomTheme()

  /*
    开的时候顺带检查「到底会不会有变化」—— 两个前提缺一不可：
      1. 必须是用户导入/创建的主题（内置主题按需求不生效）；
      2. 该主题得有背景图（渐变链必须有图源）。
    与其让用户自己去猜为什么没变化，这里直接说清楚。
  */
  const handleChange = (gradientBg: boolean) => {
    if (!gradientBg) {
      updateSetting({ 'theme.gradientBg': false })
      return
    }
    if (!isCustomTheme) toast(t('setting_basic_theme_gradient_bg_not_custom'))
    else if (!customBgPicPath && !theme['bg-image'] && !theme['bg-image-landscape']) {
      toast(t('setting_basic_theme_gradient_bg_no_bg'))
    }
    updateSetting({ 'theme.gradientBg': true, 'theme.dynamicBgGlobal': false })
  }

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label={t('setting_basic_theme_gradient_bg')}
        onChange={handleChange}
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
