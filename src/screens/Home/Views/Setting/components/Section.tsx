import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Animated, StyleSheet, TouchableOpacity, View } from 'react-native'
import type { StyleProp, ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import settingAction from '@/store/setting/action'
import Text from '@/components/common/Text'
import { SvgIcon } from '@/components/common/SvgIcon'
import { getIconSize, getPageScaleSoft } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useEnterAnimStyle } from './EnterAnim'

/**
 * 「平铺模式」：为 true 时 `Section` / `SectionCard` 不画卡片面（无底色、无描边、无圆角、无内距），
 * 内容直接铺在页面背景上 —— 上游「插件设置」那种版式。
 *
 * 用途：`Views/Theme/index.tsx`（主题管理独立页）2026-11-03 用户要求
 * 「把背景容器彻底删除，内容平铺在整个界面里」。设置页（仍要卡片）不受影响，
 * 因为它没有提供这个 Provider（默认 false）。
 */
export const SectionFlatContext = createContext(false)

/**
 * 「进场默认展开」：为 true 时分组**忽略上次保存的折叠状态**，每次进场都是展开的。
 * 用途同 `SectionFlatContext`（主题管理独立页）。
 */
export const SectionDefaultExpandedContext = createContext(false)

interface Props {
  title: string
  children: ReactNode | ReactNode[]
  sectionId?: keyof LX.AppSetting['common.sectionExpandedStatus']
  showTitle?: boolean
  contentInset?: boolean
}

interface SectionCardProps {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  containerStyle?: StyleProp<ViewStyle>
}
export const SectionCard = ({ children, contentStyle, containerStyle }: SectionCardProps) => {
  /*
    设置卡片面：与侧栏方框 / 播放列表 / 下载卡片同一个 `useSurface()`。
    原来直接用 `c-surface`（主题里写死的 22% 黑实色面），在壁纸主题下和侧栏的
    玻璃纱差一档，整页看起来比侧栏暗（2026-11-03 用户对比截图）。
  */
  const surface = useSurface()
  // 平铺模式：不画卡片面（见 `SectionFlatContext` 的注释）
  const flat = useContext(SectionFlatContext)
  /*
    2026-11-04：入场动画下沉到卡片本体 —— 所有用 `SectionCard` 的界面（设置分组、云盘配置、
    本地音乐配置…）自动获得同一套「淡入 + 0.94→1」，不需要每处再手包一遍。
    顺序由最近的 `EnterAnimScope/EnterAnimPage` 分配，没包则同时播放。
  */
  const enterAnim = useEnterAnimStyle()

  if (flat) {
    return (
      <Animated.View style={enterAnim}>
        <View style={[styles.container, containerStyle, styles.contentFlat, contentStyle]}>
          {children}
        </View>
      </Animated.View>
    )
  }

  return (
    <Animated.View style={enterAnim}>
    <View style={[styles.container, containerStyle]}>
      <View
        style={[
          styles.contentContainer,
          {
            // 与侧栏同款：半透明玻璃纱（用户要的就是这个透法，不要不透明卡面）
            backgroundColor: surface.surface,
            borderColor: surface.border,
          },
          contentStyle,
        ]}
      >
        {children}
      </View>
    </View>
    </Animated.View>
  )
}

export default ({ title, children, showTitle = true, sectionId }: Props) => {
  const theme = useTheme()
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)

  const expandedStatus = useSettingValue('common.sectionExpandedStatus')
  const collapsible = sectionId != null
  // 主题管理页要求「默认展开」：忽略上次保存的折叠状态
  const forceExpanded = useContext(SectionDefaultExpandedContext)
  const [expanded, setExpanded] = useState(() =>
    forceExpanded ? true : sectionId ? (expandedStatus[sectionId] ?? true) : true
  )
  const rotate = useRef(new Animated.Value(expanded ? 0 : 1)).current
  const rotateInterpolate = useMemo(
    () =>
      rotate.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
      }),
    [rotate]
  )

  useEffect(() => {
    if (!collapsible) return
    Animated.spring(rotate, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded, collapsible, rotate])

  const toggleExpanded = () => {
    if (!sectionId) return
    const next = !expanded
    setExpanded(next)
    settingAction.updateSetting({
      'common.sectionExpandedStatus': { ...expandedStatus, [sectionId]: next },
    })
  }

  if (!showTitle) return <View>{children}</View>

  /*
    ⚠️ 2026-11-03：上一轮误以为「设置页自带背景」，把这里的面删了 —— 用户随后澄清是**下载页**的问题。
    现在恢复分组卡片（`SectionCard` 的玻璃面），设置页保持原样。

    2026-11-04：入场动画已下沉到 `SectionCard` 本体（见该组件），这里不再重复包一层，
    否则透明度/缩放会叠加成 0.88→1，比别的界面更"弹"。
*/
  return (
    <SectionCard>
      <TouchableOpacity
        style={[styles.titleContainer, { marginBottom: s(10) }]}
        onPress={toggleExpanded}
        disabled={!collapsible}
        activeOpacity={0.7}
        accessibilityRole={collapsible ? 'button' : undefined}
        accessibilityState={collapsible ? { expanded } : undefined}
      >
        <Text
          style={{
            ...styles.title,
            borderLeftColor: theme['c-primary'],
            borderLeftWidth: s(5),
            paddingLeft: s(12),
            color: theme['c-font'],
          }}
          size={15}
        >
          {title}
        </Text>
        {collapsible ? (
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon name="collapse" rawSize={s(16)} color={theme['c-font-label']} />
          </Animated.View>
        ) : null}
      </TouchableOpacity>
      {expanded ? <View>{children}</View> : null}
    </SectionCard>
  )
}

const styles = createStyle({
  container: {
    marginBottom: getIconSize(12),
  },
  contentContainer: {
    borderRadius: getIconSize(10),
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: getIconSize(12),
    paddingVertical: getIconSize(14),
    overflow: 'hidden',
  },
  /** 平铺模式：无底、无描边、无圆角，只有上下间距 */
  contentFlat: {
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  titleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontWeight: '600',
    flex: 1,
  },
})
