import { memo, useCallback, useMemo } from 'react'

import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSidebarPerf } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'

const LIST = [
  {
    id: 'standard',
    name: 'setting_basic_sidebar_perf_standard',
  },
  {
    id: 'low',
    name: 'setting_basic_sidebar_perf_low',
  },
] as const

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  // 唯一读取口径：只走 useSidebarPerf()，不裸读 useSettingValue（见 store/setting/hook.ts）
  const sidebarPerf = useSidebarPerf()

  const list = useMemo(() => {
    return LIST.map((item) => ({ id: item.id, name: t(item.name) }))
  }, [t])

  const setPerf = useCallback(
    (id: LX.SidebarPerf) => {
      if (sidebarPerf === id) return
      updateSetting({ 'common.sidebarPerf': id })
    },
    [sidebarPerf]
  )

  return (
    <SubTitle title={t('setting_basic_sidebar_perf')}>
      <View style={styles.list}>
        {list.map(({ id, name }) => (
          <CheckBox
            key={id}
            marginRight={8}
            check={sidebarPerf == id}
            label={name}
            onChange={() => {
              setPerf(id)
            }}
            need
          />
        ))}
      </View>
      <Text style={styles.tip} size={12} color={theme['c-font-label']}>
        {t('setting_basic_sidebar_perf_tip')}
      </Text>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  tip: {
    marginTop: 6,
    paddingRight: 25,
    lineHeight: 16,
  },
})
