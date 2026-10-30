import { memo } from 'react'
import { TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { FONT, PAGE } from '@/theme/sectionMetrics'

/**
 * 区块标题（下游 `HomeFeedContent.kt:1115-1155` 的分区标题行）。
 *
 * 为什么值得抽成公共件：五屏同步下游后，每屏都要「标题 + 右侧小字动作 + 固定下留白」这一行。
 * 各页手搓的后果不是难看，是**同一行在不同页面高度/字号不同**，验收时无法判断谁对。
 *
 * 取值全部来自 `theme/sectionMetrics`：标题 15sp / 右侧动作 11sp / 标题行下留白 10dp。
 * 不传 `actionLabel` 就只是纯标题（下游大量区块没有「更多」）。
 *
 * memo：这一行不依赖任何播放/列表状态，父级列表每次滚动都不该重渲染它。
 */
interface Props {
  title: string
  /** 可选副标题，跟在标题右侧、与动作同侧但字号更小 */
  subtitle?: string
  /** 右侧动作文案（下游「更多歌单」「更多榜单」等），**带 chevron、可点击** */
  actionLabel?: string
  onPressAction?: () => void
  /**
   * 右侧**纯文字**（右对齐、**不带 chevron、不可点**）。
   * 用途：下游那种「3 个榜单」之类跟在标题行右端的计数/说明 —— 它长得像动作但不是动作，
   * 给它加箭头或点击态会让用户以为能点进去（@榜单 2026-10-30 的 D-4）。
   * 与 `actionLabel` 同时传时 **`actionLabel` 优先**：带点击语义的那个更具体，两个都渲染会挤在一行。
   */
  trailing?: string
  style?: StyleProp<ViewStyle>
}

export default memo(({ title, subtitle, actionLabel, onPressAction, trailing, style }: Props) => {
  const theme = useTheme()

  const action = actionLabel ? (
    <>
      <Text size={FONT.sectionAction} color={theme['c-primary-font']} numberOfLines={1}>
        {actionLabel}
      </Text>
      <Icon name="chevron-right" size={FONT.sectionAction} color={theme['c-primary-font']} />
    </>
  ) : trailing ? (
    <Text
      size={FONT.sectionAction}
      color={theme['c-primary-font']}
      numberOfLines={1}
      style={styles.trailing}
    >
      {trailing}
    </Text>
  ) : null

  const content = (
    <>
      <Text size={FONT.sectionTitle} color={theme['c-primary-font']} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text
          size={FONT.sectionAction}
          color={theme['c-primary-font']}
          numberOfLines={1}
          style={styles.subtitle}
        >
          {subtitle}
        </Text>
      ) : null}
      <View style={styles.spacer} />
      {action}
    </>
  )

  if (!actionLabel || !onPressAction) {
    return <View style={[styles.container, style]}>{content}</View>
  }

  return (
    <TouchableOpacity style={[styles.container, style]} activeOpacity={0.6} onPress={onPressAction}>
      {content}
    </TouchableOpacity>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: PAGE.sectionTitleGap,
  },
  subtitle: {
    marginLeft: 8,
    opacity: 0.6,
  },
  /** 右端纯文字：与动作同字号，但整体压暗一档，读起来是「说明」而不是「入口」 */
  trailing: {
    opacity: 0.6,
  },
  spacer: {
    flex: 1,
  },
})
