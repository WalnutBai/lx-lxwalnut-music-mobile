import { memo } from 'react'
import { View } from 'react-native'
import Svg, { Circle, G } from 'react-native-svg'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface DonutSegment {
  key: string
  label: string
  value: number
  color: string
}

interface Props {
  segments: DonutSegment[]
  size?: number
  strokeWidth?: number
  /** 圆环中心主文案 */
  centerTitle: string
  /** 圆环中心副文案 */
  centerSubtitle?: string
  /** 右侧图例的数值格式化 */
  formatValue?: (seg: DonutSegment) => string
}

/** 甜甜圈图：SVG 圆环 + strokeDasharray 分段 */
export default memo(
  ({ segments, size = 132, strokeWidth = 20, centerTitle, centerSubtitle, formatValue }: Props) => {
    const theme = useTheme()
    const radius = (size - strokeWidth) / 2
    const circumference = 2 * Math.PI * radius
    const total = segments.reduce((s, i) => s + i.value, 0)

    let offset = 0
    const arcs = segments
      .filter((s) => s.value > 0)
      .map((seg) => {
        const ratio = total > 0 ? seg.value / total : 0
        // 留 1px 间隙，视觉上分段更清楚
        const length = Math.max(circumference * ratio - 1.5, 0)
        const arc = {
          key: seg.key,
          color: seg.color,
          dasharray: `${length} ${circumference - length}`,
          dashoffset: -offset,
        }
        offset += circumference * ratio
        return arc
      })

    return (
      <View style={styles.container}>
        <View style={{ width: size, height: size }}>
          <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <G rotation={-90} origin={`${size / 2}, ${size / 2}`}>
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                stroke={theme['c-border-background']}
                strokeWidth={strokeWidth}
                fill="none"
              />
              {arcs.map((arc) => (
                <Circle
                  key={arc.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  stroke={arc.color}
                  strokeWidth={strokeWidth}
                  fill="none"
                  strokeDasharray={arc.dasharray}
                  strokeDashoffset={arc.dashoffset}
                />
              ))}
            </G>
          </Svg>
          <View style={styles.center} pointerEvents="none">
            <Text size={17} style={styles.centerTitle}>
              {centerTitle}
            </Text>
            {centerSubtitle ? (
              <Text size={11} color={theme['c-font-label']}>
                {centerSubtitle}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.legend}>
          {segments.map((seg) => (
            <View key={seg.key} style={styles.legendRow}>
              <View style={{ ...styles.dot, backgroundColor: seg.color }} />
              <Text size={12} numberOfLines={1} style={styles.legendLabel}>
                {seg.label}
              </Text>
              <Text size={12} color={theme['c-font-label']}>
                {formatValue ? formatValue(seg) : String(seg.value)}
              </Text>
            </View>
          ))}
        </View>
      </View>
    )
  }
)

/** 图表配色（与主题色系无关的固定调色板，保证分段可区分） */
export const CHART_COLORS = [
  '#4C8DFF',
  '#43C6AC',
  '#F7B267',
  '#F4845F',
  '#B07BE0',
  '#6EC1E4',
  '#E4677E',
  '#8FD14F',
  '#9AA5B1',
]

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  center: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerTitle: {
    fontWeight: '600',
  },
  legend: {
    flex: 1,
    paddingLeft: 14,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 3,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  legendLabel: {
    flex: 1,
    marginRight: 6,
  },
})
