import { memo, useCallback, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Text from '@/components/common/Text'
import CheckBox from '@/components/common/CheckBox'
import { updateSetting } from '@/core/common'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import {
  normalizeTopBarOrder,
  useHomeTopBarActions,
  useSettingValue,
  type HomeTopBarActionId,
} from '@/store/setting/hook'

/*
  首页 /「我的」页右上角动作的「显示与排序」（下游 `SettingsHomeDisplay.kt:101-158`：
  `settings_home_top_actions_custom_title` =「右上角操作显示与排序」，勾选即隐藏/显示，顺序可调）。

  ⚠️ 三个 id 上游**没有对应页面**（`random` / `ai` / `source`），按数据域 `store/setting/hook.ts` 的口径
  必须在渲染方跳过。这里仍然列出它们并允许排序/隐藏——否则用户没法把「未实现」的项藏掉，
  等于强迫他在顶栏留一个点了没反应的按钮。列表里会标「未实现」，不冒充可用。

  ⚠️ 与下游的**已知差异**：下游是长按拖拽排序（Miuix 拖拽列表），这里是「上移 / 下移」两个按钮。
  理由：设置树里已有三份各自实现的 `PanResponder` 拖拽（`Basic/NavMenu.tsx`、`Basic/Source.tsx`、
  `Player/FailureStrategy.tsx`），再抄第四份只会让这四份更难统一；换成上/下移是纯数据操作、零手势、
  不会和列表滚动抢手势。要改成拖拽，正确做法是先把那三份抽成一个共享件再一起换，不在这里复制第四份。

  ⚠️ 写入的是**完整 6 项顺序**（用户主动调整的结果），不是读取侧归一化的产物——
  `normalizeTopBarOrder()` 的结果只在读取侧用，绝不回写（回写会让用户永远恢复不了默认顺序）。
*/

const UNIMPLEMENTED: ReadonlySet<HomeTopBarActionId> = new Set(['random', 'ai', 'source'])

const LABEL_KEYS: Record<HomeTopBarActionId, keyof Message> = {
  random: 'setting_home_top_bar_action_random',
  analytics: 'setting_home_top_bar_action_analytics',
  ai: 'setting_home_top_bar_action_ai',
  download: 'setting_home_top_bar_action_download',
  settings: 'setting_home_top_bar_action_settings',
  source: 'setting_home_top_bar_action_source',
}

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const { order, hidden } = useHomeTopBarActions()
  // 兜底：存储里的顺序可能是脏值/缺失，写入前统一按已知 id 归一化一次再改
  const storedOrder = useSettingValue('home.topBarActionOrder')

  const handleMove = useCallback(
    (id: HomeTopBarActionId, delta: -1 | 1) => {
      const current = normalizeTopBarOrder(storedOrder)
      const from = current.indexOf(id)
      const to = from + delta
      if (from < 0 || to < 0 || to >= current.length) return
      const next = [...current]
      next.splice(from, 1)
      next.splice(to, 0, id)
      updateSetting({ 'home.topBarActionOrder': next })
    },
    [storedOrder]
  )

  const handleToggle = useCallback(
    (id: HomeTopBarActionId, show: boolean) => {
      const next = show
        ? hidden.filter((item) => item !== id)
        : hidden.includes(id)
          ? hidden
          : [...hidden, id]
      updateSetting({ 'home.hiddenTopBarActions': next })
    },
    [hidden]
  )

  const labels = useMemo(() => {
    return order.reduce(
      (acc, id) => {
        acc[id] = t(LABEL_KEYS[id])
        return acc
      },
      {} as Record<HomeTopBarActionId, string>
    )
  }, [order, t])

  return (
    <SubTitle title={t('setting_home_top_bar_actions')}>
      <View style={styles.list}>
        {order.map((id, index) => {
          const isFirst = index === 0
          const isLast = index === order.length - 1
          const isShown = !hidden.includes(id)
          return (
            <View key={id} style={styles.row}>
              <View style={styles.nameBox}>
                <CheckBox
                  check={isShown}
                  label={labels[id]}
                  onChange={(show) => handleToggle(id, show)}
                  need
                />
                {UNIMPLEMENTED.has(id) ? (
                  <Text size={11} color={theme['c-font-label']} style={styles.tag}>
                    {t('setting_home_top_bar_action_unimplemented')}
                  </Text>
                ) : null}
              </View>
              <View style={styles.actions}>
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={isFirst}
                  onPress={() => handleMove(id, -1)}
                  style={[styles.moveBtn, isFirst ? styles.moveBtnDisabled : null]}
                >
                  <Text size={12} color={theme['c-font-label']}>
                    {t('setting_home_top_bar_action_move_up')}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  activeOpacity={0.7}
                  disabled={isLast}
                  onPress={() => handleMove(id, 1)}
                  style={[styles.moveBtn, isLast ? styles.moveBtnDisabled : null]}
                >
                  <Text size={12} color={theme['c-font-label']}>
                    {t('setting_home_top_bar_action_move_down')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )
        })}
      </View>
      <Text style={styles.tip} size={12} color={theme['c-font-label']}>
        {t('setting_home_top_bar_actions_tip')}
      </Text>
    </SubTitle>
  )
})

const styles = StyleSheet.create({
  list: {
    gap: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  nameBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 6,
  },
  tag: {
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 4,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  moveBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  moveBtnDisabled: {
    opacity: 0.3,
  },
  tip: {
    marginTop: 6,
    paddingRight: 25,
    lineHeight: 16,
  },
})
