import { memo } from 'react'

import CheckBoxItem from '../../components/CheckBoxItem'
import { updateSetting } from '@/core/common'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'

/**
 * 「榜单分离」开关。
 *
 * 2026-11-02 用户要求：从「基础设置」挪到「列表布局管理」，放在
 * 「使用旧版我的列表抽屉样式」**上面**，并且**不再带那行说明注释**。
 * 语义没变：开启后榜单页拆成「排行榜」与「歌单」两个独立页面（侧栏各一个入口），
 * 消费点在 `sidebarNav` / `Vertical/Main` / `Horizontal/Main`。
 */
export default memo(() => {
  const t = useI18n()
  const split = useSettingValue('common.splitLeaderboard')

  return (
    <CheckBoxItem
      check={split}
      label={t('setting_basic_split_leaderboard')}
      onChange={(enabled) => {
        updateSetting({ 'common.splitLeaderboard': enabled })
      }}
    />
  )
})
