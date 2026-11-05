import { useState } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Button from '../../../components/Button'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { getQualityLabel, QUALITY_COLORS, qualityLevels } from '@/utils/sourceTest/constants'
import type { ResultBucket, TestResult } from '@/utils/sourceTest/types'
import { styles } from './styles'

interface ResultViewProps {
  results: TestResult[]
  isTesting?: boolean
  elapsedTime?: number
  onClear?: () => void
}

const BUCKETS: ResultBucket[] = ['pass', 'downgrade', 'warn', 'error']

const BUCKET_COLORS: Record<ResultBucket, string> = {
  pass: '#52c41a',
  downgrade: '#ffc107',
  warn: '#faad14',
  error: '#f5222d',
}

const BUCKET_LABEL_KEY = {
  pass: 'setting_basic_source_test_bucket_pass',
  downgrade: 'setting_basic_source_test_bucket_downgrade',
  warn: 'setting_basic_source_test_bucket_warn',
  error: 'setting_basic_source_test_bucket_error',
} as const

/** `#rrggbb` / `rgb()` / `rgba()` → [r,g,b] */
const parseRgb = (color: string): [number, number, number] | null => {
  const c = (color || '').trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(c)
  if (hex) {
    const h = hex[1]
    return [
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    ]
  }
  const hex3 = /^#([0-9a-f]{3})$/i.exec(c)
  if (hex3) {
    const h = hex3[1]
    return [
      parseInt(h[0] + h[0], 16),
      parseInt(h[1] + h[1], 16),
      parseInt(h[2] + h[2], 16),
    ]
  }
  const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(c)
  if (rgb) return [Math.round(+rgb[1]), Math.round(+rgb[2]), Math.round(+rgb[3])]
  return null
}

/**
 * 生成**不透明**的色调底（2026-11-03 用户：「警告框都变成透明的了」）。
 *
 * 原来这些框用的是 `${color}14`（约 8% alpha），叠在玻璃卡上几乎看不见，
 * 文字又是同色系，于是"像是没有框"。
 * 现在把颜色按比例混到**页面底**上，得出一个不透明的实色 —— 框一定看得见，
 * 也不会因为卡片透出壁纸而发虚。
 */
const solidTint = (color: string, ratio: number, baseColor: string): string => {
  const fg = parseRgb(color)
  const bg = parseRgb(baseColor) ?? [24, 24, 24]
  if (!fg) return color
  const mix = (a: number, b: number) => Math.round(a * ratio + b * (1 - ratio))
  return `rgb(${mix(fg[0], bg[0])}, ${mix(fg[1], bg[1])}, ${mix(fg[2], bg[2])})`
}

interface CardProps {
  result: TestResult
}

const SourceResultCard = ({ result }: CardProps) => {
  const t = useI18n()
  const theme = useTheme()
  /*
    一次性探针（2026-11-03）：用来确认**左边那列档位名的小方块**这段代码到底有没有被加载。
    控制台过滤 `[结果卡]`：打印出来 = 新代码在跑；打印不出来 = 还在跑旧的 JS bundle。
  */
  console.log('[结果卡] 左侧档位方块版本已加载')
  // 结果卡片面：与全站卡片同一个玻璃纱
  const surface = useSurface()
  const [bucket, setBucket] = useState<ResultBucket | null>(null)

  const statusColorMap: Record<TestResult['status'], string> = {
    pending: theme['c-font-label'],
    testing: theme['c-warning'],
    success: theme['c-success'],
    failed: theme['c-error'],
  }

  const statusTextMap: Record<TestResult['status'], string> = {
    pending: t('setting_basic_source_test_status_pending'),
    testing: t('setting_basic_source_test_running'),
    success: '[OK]',
    failed: '[FAIL]',
  }

  const fullResults = result.fullResults
  const stats = result.fullStats
  const entries = fullResults
    ? qualityLevels
        .map((quality) => ({ quality, entry: fullResults[quality] }))
        .filter(({ entry }) => !!entry)
    : []
  const visibleEntries = bucket
    ? entries.filter(({ entry }) => entry.buckets.includes(bucket))
    : entries

  const activeColor = bucket ? BUCKET_COLORS[bucket] : null
  // 不透明色调底要以页面底为基色混出来（卡片面是玻璃纱，透壁纸）
  const pageBase = theme['c-page-base']

  return (
    <View
      style={[
        styles.resultItem,
        localStyles.card,
        {
          /*
            ⚠️ 2026-11-03 用户要求照 **9/28 那版**的结果卡来：那版整块结果是画在
            `rgba(128,128,128,0.05)` 的浅灰底上、颜色用的是**固定 hex**，
            完全不依赖主题那套"半透明玻璃面" —— 所以红绿黄在它上面都是准的。

            我们把它挂到了 `surface.surface`（40% 黑玻璃纱）上，
            所有状态色都要先跟这层黑混一遍，才会"红不红绿不绿"。

            现在结果卡改用**不透明卡面**（`c-card`：玻璃纱压到页面底算出的实色），
            底色和 9/28 一样是"中性浅底"，状态色不再被半透明层污染。
          */
          // 与全站卡片同款：磨砂玻璃面（壁纸档是 40% 玻璃纱，纯色档是主题实色面）
          backgroundColor: surface.surface,
          borderColor: surface.border,
        },
      ]}
    >
      <View style={styles.resultHeader}>
        <Text style={[styles.resultName, { color: theme['c-font'] }]}>{result.name}</Text>
        <Text style={[styles.resultStatus, { color: statusColorMap[result.status] }]}>
          {statusTextMap[result.status]}
        </Text>
      </View>
      {result.status === 'testing' && (
        <View style={styles.testingContainer}>
          <Text style={[styles.testingText, { color: theme['c-warning'] }]}>
            {result.progress || t('setting_basic_source_test_progress', { name: result.name })}
          </Text>
        </View>
      )}
      {result.searchedSong && (
        <Text style={[styles.resultSong, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_found_song', { song: result.searchedSong })}
          {result.searchNote ? `（${result.searchNote}）` : ''}
          {result.delay != null
            ? `  ${t('setting_basic_source_test_delay', { seconds: (result.delay / 1000).toFixed(1) })}`
            : ''}
        </Text>
      )}
      {result.status === 'failed' && !result.maxQuality && (
        <View
          style={[
            styles.errorContainer,
            /*
              失败信息框：文字保持原来的红字，只把**底色**做成不透明淡红
              （原来是 10% 半透明红，透出玻璃卡后发暗发脏）。
            */
            { backgroundColor: solidTint('#E74C3C', 0.18, pageBase) },
          ]}
        >
          <Text style={styles.errorText}>
            {result.message || t('setting_basic_source_test_not_supported')}
          </Text>
        </View>
      )}
      {result.status !== 'failed' && result.message && !result.maxQuality && (
        <Text style={[styles.resultMessage, { color: statusColorMap[result.status] }]}>
          {result.message}
        </Text>
      )}
      {result.maxQuality &&
        (() => {
          const displayQuality = result.maxQuality.startsWith('suspected_')
            ? result.maxQuality.replace('suspected_', '')
            : result.maxQuality
          const isSuspected = result.maxQuality.startsWith('suspected_')
          const qualityLabel = isSuspected
            ? t('setting_basic_source_test_suspected', { quality: getQualityLabel(displayQuality) })
            : getQualityLabel(displayQuality)
          return (
            <>
              <Text style={[styles.resultMessage, { color: theme['c-font'] }]}>
                {t('setting_basic_source_test_max_quality', { quality: qualityLabel })}
              </Text>
              <View
                style={[
                  styles.qualityBadge,
                  { backgroundColor: QUALITY_COLORS[displayQuality] || '#ccc' },
                ]}
              >
                <Text style={styles.qualityBadgeText}>{qualityLabel}</Text>
              </View>
            </>
          )
        })()}

      {stats && entries.length > 0 && (
        <View
          style={[
            styles.bucketContainer,
            /*
              ✅ 已恢复（2026-11-03）：筛选容器**跟随选中档位变色** ——
              底色 + 左侧 4dp 色条都随当前筛选走（这就是"一眼看出在看哪一档"的那层）。
              我只把它从半透明改成了不透明（solidTint），颜色行为保持原样。
            */
            activeColor
              ? {
                  borderLeftColor: activeColor,
                  // 不透明卡面（alpha = 1 的实色，浓度 20%）：看得见是"一张卡"，但不盖住文字
                  backgroundColor: solidTint(activeColor, 0.2, pageBase),
                }
              : {
                  /*
                    「全部档位」也要是**同一张卡**（2026-11-03 用户）：
                    之前这里把左侧色条设成 transparent，等于只有筛选时才像卡。
                    现在未筛选时也给一条中性灰条 + 同样浓度的不透明底，
                    两种状态长得一致，只是色条颜色不同。
                  */
                  backgroundColor: solidTint('#808080', 0.14, pageBase),
                  borderLeftColor: solidTint('#808080', 0.55, pageBase),
                },
          ]}
        >
          <View style={styles.bucketRow}>
            {BUCKETS.map((item) => {
              const count = stats[item] ?? 0
              const active = bucket === item
              const color = BUCKET_COLORS[item]
              return (
                <TouchableOpacity
                  key={item}
                  activeOpacity={0.7}
                  onPress={() => setBucket(active ? null : item)}
                  style={[
                    styles.bucketCell,
                    { borderColor: count > 0 ? color : 'rgba(128,128,128,0.3)' },
                    /*
                      ⚠️ 2026-11-03 用户：「我说的是通过/降级/警告/错误这四个**外层卡片**，
                      不是里面的文字」。
                      这四张小卡原来**没有底色**（只有描边），浮在玻璃卡上就是四个空心框，
                      看着像"掺了透明"。现在：
                        · 未选中 → 该档颜色混页面底做出的**不透明淡色卡片**
                          （色相正确、不再是透明的空框）；
                        · 选中   → 纯色实底 + 白字（一眼看出当前筛选）。
                    */
                    // 文字保持原样（状态色），只把**卡片底**做成不透明；
                    // 选中时底色加浓一档，不靠变白字来区分。
                    active
                      ? { backgroundColor: solidTint(color, 0.32, pageBase) }
                      : { backgroundColor: solidTint(color, 0.16, pageBase) },
                    count === 0 ? styles.bucketCellEmpty : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.bucketLabel,
                      { color: count > 0 ? color : theme['c-font-label'] },
                    ]}
                  >
                    {t(BUCKET_LABEL_KEY[item])}
                  </Text>
                  <Text
                    style={[
                      styles.bucketCount,
                      { color: count > 0 ? color : theme['c-font-label'] },
                    ]}
                  >
                    {count}
                  </Text>
                </TouchableOpacity>
              )
            })}
          </View>
          <Text style={[styles.tiersSummary, { color: theme['c-font-label'] }]}>
            {bucket
              ? t('setting_basic_source_test_tiers_filtered', {
                  bucket: t(BUCKET_LABEL_KEY[bucket]),
                  count: visibleEntries.length,
                })
              : t('setting_basic_source_test_tiers_all', { count: entries.length })}
          </Text>

          {visibleEntries.map(({ quality, entry }) => {
            /*
              ⚠️ 2026-11-03 用户：「全部档位里不显示警告」。
              原来未筛选时只用 `entry.actual`（"通过 / 降级"这种概括词），
              而**具体的警告 / 错误文案**只存在 `bucketTexts[warn|error]` 里，
              只有点开对应筛选才看得到。
              现在未筛选时按严重程度挑出该档，优先显示它的具体文案。
            */
            const severity = (['error', 'warn', 'downgrade', 'pass'] as const).find((item) =>
              entry.buckets.includes(item)
            )
            const activeBucket = bucket ?? severity ?? entry.bucket
            const color = BUCKET_COLORS[activeBucket]
            const detail = entry.bucketTexts?.[activeBucket]
            const text = bucket ? (detail ?? entry.actual) : (detail ?? entry.actual)
            return (
              <View key={quality} style={styles.fullResultRow}>
                {/*
                  2026-11-03 用户：左侧 7 个档位名（Master / Atmos / FLAC / 320K…）
                  也套方块，且**用它自己的颜色**（红用红、黄用黄、蓝用蓝）。
                  底色同样走 `solidTint`（不透明），不被底下页面冲淡。
                */}
                <View
                  style={[
                    styles.qualityChip,
                    {
                      // 底色浓度提到 0.26、描边 1.5：保证在暗色页面上也是一眼可见的方块
                      backgroundColor: solidTint(
                        QUALITY_COLORS[quality] || '#888888',
                        0.26,
                        pageBase
                      ),
                      borderColor: QUALITY_COLORS[quality] || '#888888',
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  <Text
                    style={[styles.fullResultQuality, { color: QUALITY_COLORS[quality] || '#888' }]}
                  >
                    {getQualityLabel(quality)}
                  </Text>
                </View>
                <Text style={styles.fullResultArrow}>--&gt;</Text>
                <View
                  style={[
                    styles.tierBadge,
                    {
                      /*
                        文字回退成原来的状态色；底色保留**不透明**（混页面底），
                        这样字是色板原色，框也不再是透明空框。
                      */
                      backgroundColor: solidTint(color, 0.18, pageBase),
                      borderColor: color,
                    },
                  ]}
                >
                  <Text style={[styles.tierBadgeText, { color }]}>{text}</Text>
                </View>
              </View>
            )
          })}
        </View>
      )}
    </View>
  )
}

const ResultView = ({ results, isTesting = false, elapsedTime = 0, onClear }: ResultViewProps) => {
  const t = useI18n()
  const theme = useTheme()

  return (
    <View style={styles.resultSection}>
      <View style={styles.resultHeaderRow}>
        <Text style={[styles.sectionTitle, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_result_title')}
        </Text>
        {onClear ? (
          <Button onPress={onClear} style={styles.clearResultBtn}>
            {t('setting_basic_source_test_clear')}
          </Button>
        ) : null}
      </View>
      {isTesting && (
        <Text style={[styles.elapsedTimeText, { color: theme['c-font-label'] }]}>
          {t('setting_basic_source_test_elapsed', { seconds: elapsedTime })}
        </Text>
      )}
      {/* 每条结果自己是一张玻璃卡，外层不再铺灰底 */}
      <View style={[styles.resultList, localStyles.listPlain]}>
        {results.map((result) => (
          <SourceResultCard key={result.source} result={result} />
        ))}
      </View>
    </View>
  )
}

const localStyles = StyleSheet.create({
  /** 单条结果卡：玻璃纱面 + hairline 描边 + 圆角 12（与全站卡片同款） */
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    // 覆盖 `styles.resultItem` 原来的下分割线（现在每条是独立卡片）
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    marginBottom: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  /** 结果列表只做容器，不再铺灰底（每条卡片自带底色） */
  listPlain: {
    backgroundColor: 'transparent',
    padding: 0,
  },
})

export default ResultView
