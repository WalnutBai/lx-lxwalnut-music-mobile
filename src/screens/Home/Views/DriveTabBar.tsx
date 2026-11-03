import { memo, useCallback, useMemo, useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { setNavActiveId } from '@/core/common'
import { SEARCH } from '@/theme/sectionMetrics'

export type DriveId = 'webdav' | 'onedrive'

interface DriveTabItem {
  key: string
  label: string
}

const DRIVE_IDS: DriveId[] = ['webdav', 'onedrive']

const S = {
  chipRadiusFull: SEARCH.chip.radius,
  chipPaddingH: SEARCH.chip.paddingH,
  chipFont: SEARCH.chip.font,
  chipGap: 4,
  chipH: 34,
  pillShellPad: 3,
  pillShellH: 34 + 6,
  curtainMaxH: SEARCH.curtain.maxHeight,
  curtainRadius: SEARCH.curtain.radius,
  rowPaddingH: 12,
  rowPaddingV: 8,
  rowGap: 8,
} as const

const estimateTextWidth = (text = '', fontSize: number): number => {
  let width = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    width += code > 0x2e80 ? fontSize : fontSize * 0.55
  }
  return width
}

interface ChipProps {
  label: string
  selected: boolean
  onPress: () => void
}

const Chip = memo(({ label, selected, onPress }: ChipProps) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <View
      style={[styles.chipClip, { backgroundColor: selected ? surface.elevated : 'transparent' }]}
    >
      <Pressable
        android_ripple={{ color: theme['c-primary-light-200-alpha-700'], borderless: false }}
        onPress={onPress}
        style={({ pressed }) => [
          styles.chip,
          Platform.OS === 'android' ? null : { opacity: pressed ? 0.6 : 1 },
        ]}
      >
        <Text
          size={S.chipFont}
          color={selected ? theme['c-font'] : theme['c-font-label']}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Pressable>
    </View>
  )
})

interface DriveTabBarProps {
  drive?: DriveId
  tabs: readonly DriveTabItem[]
  activeTab: string
  onChangeTab: (key: string) => void
  onSwitchDrive?: (id: DriveId) => void
  inline?: boolean
}

const DriveTabBar = memo(
  ({ drive, tabs, activeTab, onChangeTab, onSwitchDrive, inline = false }: DriveTabBarProps) => {
    const theme = useTheme()
    const surface = useSurface()
    const t = useI18n()
    const [curtainOpen, setCurtainOpen] = useState(false)
    const [labelW, setLabelW] = useState(0)

    const driveLabel = useCallback(
      (id: DriveId) => t(id === 'webdav' ? 'nav_webdav' : 'nav_onedrive'),
      [t]
    )

    const handleSwitchDrive = useCallback(
      (next: DriveId) => {
        setCurtainOpen(false)
        if (next === drive) return
        if (onSwitchDrive) onSwitchDrive(next)
        else setNavActiveId(next === 'webdav' ? 'nav_webdav' : 'nav_onedrive')
      },
      [drive, onSwitchDrive]
    )

    const curtainOptions = useMemo(
      () => (drive ? [drive, ...DRIVE_IDS.filter((id) => id !== drive)] : []),
      [drive]
    )

    const curtainWidth = useMemo(() => {
      const estimate = Math.max(
        ...DRIVE_IDS.map((id) => estimateTextWidth(driveLabel(id), S.chipFont))
      )
      return Math.ceil(labelW > 0 ? labelW : estimate) + S.chipPaddingH * 2 + S.pillShellPad * 2
    }, [labelW, driveLabel])

    return (
      <>
        <View
          style={styles.measureRow}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {DRIVE_IDS.map((id) => (
            <Text
              key={id}
              size={S.chipFont}
              numberOfLines={1}
              onLayout={({ nativeEvent }) => {
                const width = nativeEvent.layout.width
                setLabelW((prev) => (width > prev ? width : prev))
              }}
              onTextLayout={({ nativeEvent }) => {
                const width = nativeEvent.lines[0]?.width ?? 0
                setLabelW((prev) => (width > prev ? width : prev))
              }}
            >
              {driveLabel(id)}
            </Text>
          ))}
        </View>

        <View
          style={[styles.row, inline ? styles.rowInline : null, drive ? null : styles.rowCentered]}
        >
          {drive ? (
            <View>
              <View
                style={[
                  styles.pillShell,
                  {
                    backgroundColor: surface.surface,
                    borderColor: surface.border,
                    borderWidth: StyleSheet.hairlineWidth,
                  },
                  curtainOpen ? styles.pillShellHidden : null,
                ]}
              >
                <Chip
                  label={driveLabel(drive)}
                  selected
                  onPress={() => setCurtainOpen((open) => !open)}
                />
              </View>

              {curtainOpen ? (
                <View
                  style={[
                    styles.curtain,
                    {
                      width: curtainWidth,
                      /*
                        ⚠️ 2026-11-03 用户：「云盘切换的胶囊里有个正方形」。
                        两个来源都在这一块：
                          ① 底色用的是 `c-surface-elevated`（**半透明**），
                             下拉列表浮在胶囊上，底下的胶囊边、圆角全透上来 → 像套了个方框；
                          ② `elevation: 10` 在 Android 上按**外轮廓**投影，
                             圆角被近似成多边形，边缘渗出一圈方形暗斑。
                        改成不透明的弹层色 + 去掉 elevation（阴影交给描边表达）。
                      */
                      backgroundColor: theme['c-popup-background'],
                      borderColor: surface.border,
                      borderWidth: StyleSheet.hairlineWidth,
                    },
                  ]}
                >
                  {curtainOptions.map((id) => (
                    <Chip
                      key={id}
                      label={driveLabel(id)}
                      selected={id === drive}
                      onPress={() => handleSwitchDrive(id)}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          <View
            style={[
              styles.tabShell,
              {
                backgroundColor: surface.surface,
                borderColor: surface.border,
                borderWidth: StyleSheet.hairlineWidth,
              },
            ]}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              bounces={false}
              style={styles.pillScroll}
              contentContainerStyle={styles.pillRow}
            >
              {tabs.map((tab) => (
                <Chip
                  key={tab.key}
                  label={tab.label}
                  selected={tab.key === activeTab}
                  onPress={() => onChangeTab(tab.key)}
                />
              ))}
            </ScrollView>
          </View>
        </View>
      </>
    )
  }
)

export default DriveTabBar

const styles = StyleSheet.create({
  measureRow: {
    height: 0,
    flexDirection: 'row',
    opacity: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: S.rowGap,
    paddingHorizontal: S.rowPaddingH,
    paddingVertical: S.rowPaddingV,
  },
  rowCentered: {
    justifyContent: 'center',
  },
  rowInline: {
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  chipClip: {
    borderRadius: S.chipRadiusFull,
    overflow: 'hidden',
  },
  chip: {
    height: S.chipH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.chipPaddingH,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillShell: {
    flexDirection: 'row',
    alignItems: 'center',
    height: S.pillShellH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.pillShellPad,
    // 必须裁圆：外壳半透明 + 内部胶囊也半透明，不裁的话边缘会露出直角
    overflow: 'hidden',
  },
  pillShellHidden: {
    opacity: 0,
  },
  tabShell: {
    flexGrow: 0,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: S.pillShellH,
    borderRadius: S.chipRadiusFull,
    paddingHorizontal: S.pillShellPad,
    overflow: 'hidden',
  },
  pillScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: S.chipGap,
  },
  curtain: {
    position: 'absolute',
    top: 0,
    left: 0,
    maxHeight: S.curtainMaxH,
    borderRadius: S.curtainRadius,
    padding: S.pillShellPad,
    gap: S.chipGap,
    alignItems: 'center',
    zIndex: 10,
    // 不加 elevation：Android 会按多边形外轮廓投影，圆角里渗出方形暗斑（用户反复反馈）
    overflow: 'hidden',
  },
})
