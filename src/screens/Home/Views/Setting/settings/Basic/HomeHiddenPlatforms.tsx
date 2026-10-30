import { memo, useCallback, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import CheckBox from '@/components/common/CheckBox'
import Text from '@/components/common/Text'
import { useSettingValue } from '@/store/setting/hook'
import { useTheme } from '@/store/theme/hook'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { toast } from '@/utils/tools'

/*
  首页顶部平台栏的「隐藏平台」写入口 —— 数据键 `home.hiddenOnlinePlatforms`。

  消费侧在首页：`screens/Home/Vertical/homeFeed.ts:54-59` 的 `visibleFeedSources()` 按它过滤
  （下游 `HomeFeedContent.kt:144-149` 同语义），并且当前平台被隐藏时由 `HomePage.tsx:255-258`
  自动切到第一个可见平台。所以这里**只负责改这个数组**，不做任何页面判断。

  ⚠️ 至少保留一个平台：`visibleFeedSources()` 在「全隐藏」时会回退成「全部显示」（那是不让首页
    变成空白页的兜底），这跟用户刚关掉全部的心智相反。所以这里把最后一个可见平台锁住并提示，
    而不是让首页去"纠正"用户。
  ⚠️ 平台清单与顺序取自 `homeFeed.ts:36-42` 的 `FEED_SOURCES`（tx/wy/kg/kw/mg）；
    显示名用既有的 `source_*` 文案键，不新造平台名。
*/

const PLATFORMS = [
  { id: 'tx', labelKey: 'source_tx' },
  { id: 'wy', labelKey: 'source_wy' },
  { id: 'kg', labelKey: 'source_kg' },
  { id: 'kw', labelKey: 'source_kw' },
  { id: 'mg', labelKey: 'source_mg' },
] as const satisfies ReadonlyArray<{ id: LX.OnlineSource; labelKey: keyof Message }>

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const hidden = useSettingValue('home.hiddenOnlinePlatforms')

  const hiddenList = useMemo(
    () => (Array.isArray(hidden) ? hidden.map(String) : []),
    [hidden]
  )
  const visibleCount = PLATFORMS.length - hiddenList.filter((id) =>
    PLATFORMS.some((p) => p.id === id)
  ).length

  const handleToggle = useCallback(
    (id: LX.OnlineSource, show: boolean) => {
      const current = Array.isArray(hidden) ? hidden.slice() : []
      if (!show) {
        // 关掉最后一个可见平台时直接拒绝：全部隐藏会让首页回退成"全部显示"，与用户意图相反。
        if (visibleCount <= 1) {
          toast(t('setting_home_hidden_platforms_keep_one'))
          return
        }
        if (!current.includes(id)) current.push(id)
      } else {
        const index = current.indexOf(id)
        if (index >= 0) current.splice(index, 1)
      }
      updateSetting({ 'home.hiddenOnlinePlatforms': current })
    },
    [hidden, visibleCount, t]
  )

  const labels = useMemo(() => {
    return PLATFORMS.reduce(
      (acc, p) => {
        acc[p.id] = t(p.labelKey)
        return acc
      },
      {} as Record<string, string>
    )
  }, [t])

  return (
    <SubTitle title={t('setting_home_hidden_platforms')}>
      <View style={styles.list}>
        {PLATFORMS.map(({ id }) => (
          <CheckBox
            key={id}
            marginRight={8}
            check={!hiddenList.includes(id)}
            label={labels[id]}
            onChange={(show) => handleToggle(id, show)}
            need
          />
        ))}
      </View>
      <Text style={styles.tip} size={12} color={theme['c-font-label']}>
        {t('setting_home_hidden_platforms_tip')}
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
