import { memo } from 'react'
import { View } from 'react-native'

import CheckBoxItem from '../../components/CheckBoxItem'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'

export default memo(() => {
  const t = useI18n()
  const enabled = useSettingValue('theme.dynamicBgGlobal')

  return (
    <View style={styles.content}>
      <CheckBoxItem
        check={enabled}
        label={t('setting_basic_theme_dynamic_bg_global')}
        /*
          ⚠️ 与「主题模糊渐变」（`theme.gradientBg`）互斥：一个是当前歌曲封面、一个是主题背景图，
          两者都是全屏背景，同时开只会互相打架。打开这里就顺带关掉它；
          反向同理，见 `IsThemeGradientBg.tsx`。
        */
        onChange={(dynamicBgGlobal) =>
          updateSetting(
            dynamicBgGlobal
              ? { 'theme.dynamicBgGlobal': true, 'theme.gradientBg': false }
              : { 'theme.dynamicBgGlobal': false }
          )
        }
      />
    </View>
  )
})

const styles = createStyle({
  content: {
    marginTop: 5,
  },
})
