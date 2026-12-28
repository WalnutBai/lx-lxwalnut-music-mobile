import { localizeZhTw } from '@/lang/zhTw'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Dimensions, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import AnimatedSlideUpPanel, { type AnimatedSlideUpPanelType } from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import {
  DAILY_N_OPTIONS,
  RADIO_N_OPTIONS,
  STRENGTH_OPTIONS,
  bumpDailySalt,
  clearDislikes,
  clearManualWeights,
  getLearnedArtists,
  getProfileForDisplay,
  setManualWeight,
  setPrefs,
  type LearnedArtist,
  type RecProfile,
} from '@/core/localRec'
import { useLocalDislikes, useLocalRecPrefs } from '@/core/localRec/hooks'
import useBottomInset from '@/hooks/useBottomInset'
import { useWindowSize } from '@/utils/hooks'

const Chip = ({
  label,
  active,
  onPress,
}: {
  label: string
  active: boolean
  onPress: () => void
}) => {
  const theme = useTheme()
  const surface = useSurface()
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={[
        styles.chip,
        {
          backgroundColor: active ? theme['c-primary'] : surface.elevated,
          borderColor: active ? theme['c-primary'] : surface.border,
        },
      ]}
    >
      <Text size={12} color={active ? '#fff' : theme['c-font']} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

const NumberField = ({
  value,
  suffix,
  onCommit,
  placeholder,
  clearable = false,
  compact = false,
}: {
  value: number | string
  suffix?: string
  onCommit: (value: string) => void
  placeholder?: string
  clearable?: boolean
  compact?: boolean
}) => {
  const theme = useTheme()
  const surface = useSurface()
  const [text, setText] = useState(String(value))

  useEffect(() => {
    setText(String(value))
  }, [value])

  return (
    <View
      style={[
        compact ? styles.fieldCompact : styles.field,
        { borderColor: surface.border, backgroundColor: surface.elevated },
      ]}
    >
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={() => onCommit(text)}
        onSubmitEditing={() => onCommit(text)}
        keyboardType={clearable ? 'numbers-and-punctuation' : 'numeric'}
        returnKeyType="done"
        selectTextOnFocus
        placeholder={placeholder ? localizeZhTw(placeholder) : placeholder}
        placeholderTextColor={theme['c-font-label']}
        style={[styles.fieldInput, { color: theme['c-font'] }]}
      />
      {suffix ? (
        <Text size={11} color={theme['c-font-label']} style={styles.fieldSuffix}>
          {suffix}
        </Text>
      ) : null}
    </View>
  )
}

export default ({ onClose }: { onClose: () => void }) => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()
  const prefs = useLocalRecPrefs()
  const dislikes = useLocalDislikes()
  const bottomInset = useBottomInset()
  const { height: windowHeight } = useWindowSize()
  const panelRef = useRef<AnimatedSlideUpPanelType>(null)
  const panelHeight = Math.floor((windowHeight || Dimensions.get('window').height) * 0.86)
  const manualWeights = useSettingValue('localRec.artistWeights')
  const [profile, setProfile] = useState<RecProfile | null>(null)

  useEffect(() => {
    panelRef.current?.setVisible(true)
  }, [])

  useEffect(() => {
    let cancelled = false
    void getProfileForDisplay()
      .then((p) => {
        if (!cancelled) setProfile(p)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const learned = useMemo(() => {
    if (!profile) return [] as LearnedArtist[]
    return getLearnedArtists(profile, 12)
  }, [profile, manualWeights])

  const strengthLabel = useMemo(() => (value: number) => `${value.toFixed(1)}×`, [])

  const manualCount = Object.keys(manualWeights ?? {}).length

  const commitWeight = useCallback(
    (item: LearnedArtist) => (raw: string) => {
      const trimmed = raw.trim()
      if (!trimmed) {
        setManualWeight(item.key, null)
        void bumpDailySalt().catch(() => {})
        return
      }
      const n = Number(trimmed.replace(/[^0-9.]/g, ''))
      if (!n || isNaN(n)) {
        toast(t('local_home_prefs_invalid'))
        return
      }
      setManualWeight(item.key, Math.min(30, Math.max(0, n)))
      void bumpDailySalt().catch(() => {})
    },
    [t]
  )

  const handleClearManual = useCallback(() => {
    clearManualWeights()
    void bumpDailySalt().catch(() => {})
    toast(t('local_home_prefs_taste_cleared'))
  }, [t])

  const togglePreferFav = useCallback(() => {
    setPrefs({ preferFav: !prefs.preferFav })
  }, [prefs.preferFav])

  const handleClearDislikes = useCallback(() => {
    void confirmDialog({
      message: t('local_home_prefs_clear_dislike'),
      confirmButtonText: t('local_home_prefs_clear_dislike'),
      cancelButtonText: t('cancel'),
    }).then((ok) => {
      if (ok) clearDislikes()
    })
  }, [t])

  const commitStrength = useCallback(
    (raw: string) => {
      const n = Number(raw.replace(/[^0-9.]/g, ''))
      if (isNaN(n)) {
        toast(t('local_home_prefs_invalid'))
        return
      }
      const clamped = Math.min(3, Math.max(0, n))
      setPrefs({ strength: clamped })
    },
    [t]
  )

  const commitCount = useCallback(
    (key: 'dailyN' | 'radioN', min: number, max: number) => (raw: string) => {
      const n = Math.floor(Number(raw.replace(/[^0-9]/g, '')))
      if (!n || isNaN(n)) {
        toast(t('local_home_prefs_invalid'))
        return
      }
      setPrefs({ [key]: Math.min(max, Math.max(min, n)) })
    },
    [t]
  )

  const handleResetPrefs = useCallback(() => {
    setPrefs({ strength: 1, dailyN: 100, radioN: 50, preferFav: true })
    void bumpDailySalt().catch(() => {})
    toast(t('local_home_prefs_reset_done'))
  }, [t])

  return (
    <AnimatedSlideUpPanel ref={panelRef} onHide={onClose} height={panelHeight} inline>
      <View style={[styles.panelContent, { backgroundColor: theme['c-root-background'] }]}>
        <PanelSheetBackground />
        <PanelHandle onDragClose={() => panelRef.current?.setVisible(false)} />
        <View style={styles.panelHead}>
          <Text size={17} color={theme['c-font']} style={styles.panelTitle}>
            {t('local_home_prefs_title')}
          </Text>
          <TouchableOpacity
            onPress={() => panelRef.current?.setVisible(false)}
            style={styles.closeBtn}
            activeOpacity={0.7}
          >
            <Icon name="close" size={16} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
        <ScrollView
          style={styles.scrollView}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scroll,
            { paddingHorizontal: 16, paddingBottom: bottomInset + 20 },
          ]}
        >
          <View
            style={[
              styles.card,
              { backgroundColor: surface.surface, borderColor: surface.border },
            ]}
          >
            <View style={styles.block}>
              <View style={styles.blockHead}>
                <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                  {t('local_home_prefs_strength')}
                </Text>
                <NumberField value={prefs.strength} suffix="×" onCommit={commitStrength} />
              </View>
              <Text size={11} color={theme['c-font-label']} style={styles.blockHint}>
                {t('local_home_prefs_hint')}
              </Text>
              <View style={styles.chipRow}>
                {[0, ...STRENGTH_OPTIONS].map((value) => (
                  <Chip
                    key={value}
                    label={strengthLabel(value)}
                    active={Math.abs(prefs.strength - value) < 0.01}
                    onPress={() => setPrefs({ strength: value })}
                  />
                ))}
              </View>
              <Text size={11} color={theme['c-font-label']} style={styles.blockTip}>
                {t('local_home_prefs_strength_tip')}
              </Text>
            </View>
            <View style={[styles.divider, { backgroundColor: surface.border }]} />
            <View style={styles.block}>
              <View style={styles.blockHead}>
                <View style={styles.blockTitleWrap}>
                  <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                    {t('local_home_prefs_daily')}
                  </Text>
                  <Text size={11} color={theme['c-font-label']} style={styles.blockHint}>
                    {t('local_home_prefs_count_hint')}
                  </Text>
                </View>
                <NumberField
                  value={prefs.dailyN}
                  suffix={t('local_home_unit_song')}
                  onCommit={commitCount('dailyN', 1, 500)}
                />
              </View>
              <View style={styles.chipRow}>
                {DAILY_N_OPTIONS.map((value) => (
                  <Chip
                    key={value}
                    label={`${value}`}
                    active={prefs.dailyN === value}
                    onPress={() => setPrefs({ dailyN: value })}
                  />
                ))}
              </View>
            </View>
            <View style={[styles.divider, { backgroundColor: surface.border }]} />
            <View style={styles.block}>
              <View style={styles.blockHead}>
                <View style={styles.blockTitleWrap}>
                  <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                    {t('local_home_prefs_radio')}
                  </Text>
                  <Text size={11} color={theme['c-font-label']} style={styles.blockHint}>
                    {t('local_home_prefs_count_hint')}
                  </Text>
                </View>
                <NumberField
                  value={prefs.radioN}
                  suffix={t('local_home_unit_song')}
                  onCommit={commitCount('radioN', 1, 300)}
                />
              </View>
              <View style={styles.chipRow}>
                {RADIO_N_OPTIONS.map((value) => (
                  <Chip
                    key={value}
                    label={`${value}`}
                    active={prefs.radioN === value}
                    onPress={() => setPrefs({ radioN: value })}
                  />
                ))}
              </View>
            </View>
            <View style={[styles.divider, { backgroundColor: surface.border }]} />
            <View style={[styles.block, styles.blockInline]}>
              <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                {t('local_home_prefs_fav')}
              </Text>
              <Chip
                label={prefs.preferFav ? t('local_home_on') : t('local_home_off')}
                active={prefs.preferFav}
                onPress={togglePreferFav}
              />
            </View>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: surface.surface, borderColor: surface.border },
            ]}
          >
            <View style={styles.block}>
              <View style={styles.blockHead}>
                <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                  {t('local_home_prefs_taste_title', { count: learned.length })}
                </Text>
                {manualCount > 0 ? (
                  <TouchableOpacity activeOpacity={0.7} onPress={handleClearManual}>
                    <Text size={11} color={theme['c-primary']}>
                      {t('local_home_prefs_taste_clear')}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
              <Text size={11} color={theme['c-font-label']} style={styles.blockHint}>
                {t('local_home_prefs_taste_hint', { manual: manualCount })}
              </Text>
              {learned.length ? (
                <View style={styles.tasteGrid}>
                  {learned.map((item) => (
                    <View
                      key={item.key}
                      style={[
                        styles.tasteItem,
                        {
                          backgroundColor: surface.elevated,
                          borderColor: item.manual ? theme['c-primary'] : 'transparent',
                        },
                      ]}
                    >
                      <Text
                        size={12}
                        color={theme['c-font']}
                        numberOfLines={1}
                        style={styles.tasteName}
                      >
                        {item.name}
                      </Text>
                      <NumberField
                        value={item.weight}
                        clearable
                        compact
                        placeholder={localizeZhTw('自动')}
                        onCommit={commitWeight(item)}
                      />
                    </View>
                  ))}
                </View>
              ) : (
                <Text size={11} color={theme['c-font-label']} style={styles.tasteEmpty}>
                  {t('local_home_prefs_taste_empty')}
                </Text>
              )}
              <Text size={10} color={theme['c-font-label']} style={styles.blockTip}>
                {t('local_home_prefs_taste_desc')}
              </Text>
            </View>
            <View style={[styles.divider, { backgroundColor: surface.border }]} />
            <View style={[styles.block, styles.blockInline]}>
              <Text size={14} color={theme['c-font']} style={styles.blockTitle}>
                {t('local_home_prefs_dislike', { count: dislikes.length })}
              </Text>
              <Chip
                label={t('local_home_prefs_clear_dislike')}
                active={false}
                onPress={handleClearDislikes}
              />
            </View>
          </View>

          <View
            style={[
              styles.algoBox,
              { backgroundColor: surface.elevated, borderColor: surface.border },
            ]}
          >
            <Text size={12} color={theme['c-font']} style={styles.algoTitle}>
              {t('local_home_prefs_algo_title')}
            </Text>
            {[
              'local_home_prefs_algo_1',
              'local_home_prefs_algo_2',
              'local_home_prefs_algo_3',
              'local_home_prefs_algo_4',
            ].map((key) => (
              <Text key={key} size={11} color={theme['c-font-label']} style={styles.algoLine}>
                {'· '}
                {t(key as any)}
              </Text>
            ))}
            <Text size={11} color={theme['c-font-label']} style={styles.algoTip}>
              {t('local_home_prefs_reset_tip')}
            </Text>
          </View>

          <View style={styles.resetBlock}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleResetPrefs}
              style={[styles.resetBtn, { backgroundColor: theme['c-primary'] }]}
            >
              <Text size={14} color="#fff">
                {t('local_home_prefs_reset')}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </View>
    </AnimatedSlideUpPanel>
  )
}

const styles = StyleSheet.create({
  panelContent: {
    flex: 1,
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 10,
  },
  panelTitle: {
    fontWeight: '700',
  },
  closeBtn: {
    padding: 4,
  },
  scrollView: {
    flex: 1,
  },
  scroll: {
    paddingBottom: 20,
  },
  card: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 12,
    overflow: 'hidden',
  },
  block: {
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  blockInline: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  blockHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  blockTitleWrap: {
    flex: 1,
    minWidth: 0,
  },
  blockTitle: {
    fontWeight: '600',
  },
  blockHint: {
    marginTop: 4,
    lineHeight: 16,
  },
  blockTip: {
    marginTop: 8,
    lineHeight: 16,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  chip: {
    height: 30,
    paddingHorizontal: 12,
    borderRadius: 15,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    minWidth: 90,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 18,
    paddingHorizontal: 12,
  },
  fieldInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
    textAlign: 'center',
  },
  fieldCompact: {
    width: 64,
    height: 30,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 15,
    paddingHorizontal: 6,
  },
  fieldSuffix: {
    marginLeft: 4,
  },
  tasteGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  tasteItem: {
    width: '48.5%',
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingLeft: 10,
    paddingRight: 6,
    paddingVertical: 6,
    marginBottom: 8,
  },
  tasteName: {
    flex: 1,
    marginRight: 6,
  },
  tasteEmpty: {
    marginTop: 10,
  },
  algoBox: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  algoTitle: {
    fontWeight: '600',
    marginBottom: 6,
  },
  algoLine: {
    lineHeight: 18,
  },
  algoTip: {
    marginTop: 6,
    lineHeight: 16,
  },
  resetBlock: {
    marginTop: 0,
    paddingBottom: 8,
  },
  resetBtn: {
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
