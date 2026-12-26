import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'

import Text from '@/components/common/Text'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import AkSwitch from '@/screens/Home/Views/Setting/prts/AkSwitch'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import { useI18n, type Message } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { clearPlayStats } from '@/core/player/playStatsStore'
import SectionCard from '../components/Card'
import { STATS, HAIR, useStatsTokens } from '../components/tokens'
import { hexAlpha } from '../components/format'
import { showToast } from '../components/toast'

type ModeKey =
  | 'playStats.enableOnline'
  | 'playStats.enableLocal'
  | 'playStats.enableWeb'
  | 'playStats.enableXiaoai'

const MODE_ITEMS: { key: ModeKey; labelKey: keyof Message }[] = [
  { key: 'playStats.enableOnline', labelKey: 'play_stats_config_mode_online' },
  { key: 'playStats.enableLocal', labelKey: 'play_stats_config_mode_local' },
  { key: 'playStats.enableWeb', labelKey: 'play_stats_config_mode_web' },
  { key: 'playStats.enableXiaoai', labelKey: 'play_stats_config_mode_xiaoai' },
]

const MIN_THRESHOLD = 1
const MAX_THRESHOLD = 120

const clampThreshold = (value: number) =>
  Math.min(MAX_THRESHOLD, Math.max(MIN_THRESHOLD, value))

const ModeRow = memo(
  ({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => {
    const { s, c } = useStatsTokens()

    return (
      <View style={{ height: s(STATS.rowH), flexDirection: 'row', alignItems: 'center' }}>
        <Text
          size={14}
          color={c.fg}
          numberOfLines={2}
          style={{ flex: 1, lineHeight: s(18), paddingRight: s(10) }}
        >
          {label}
        </Text>
        <AkSwitch value={checked} onChange={onChange} />
      </View>
    )
  }
)

export default memo(() => {
  const { s, c } = useStatsTokens()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const minListen = useSettingValue('playStats.minListenSeconds')
  const enableOnline = useSettingValue('playStats.enableOnline')
  const enableLocal = useSettingValue('playStats.enableLocal')
  const enableWeb = useSettingValue('playStats.enableWeb')
  const enableXiaoai = useSettingValue('playStats.enableXiaoai')
  const confirmRef = useRef<ConfirmAlertType>(null)
  const focusedRef = useRef(false)
  const [thresholdText, setThresholdText] = useState(String(minListen))

  useEffect(() => {
    if (focusedRef.current) return
    setThresholdText(String(minListen))
  }, [minListen])

  const handleThresholdChange = useCallback((text: string) => {
    const digits = text.replace(/\D/g, '').slice(0, 3)
    setThresholdText(digits)
    if (!digits) return
    updateSetting({ 'playStats.minListenSeconds': clampThreshold(parseInt(digits, 10)) })
  }, [])

  const handleThresholdFocus = useCallback(() => {
    focusedRef.current = true
  }, [])

  const handleThresholdBlur = useCallback(() => {
    focusedRef.current = false
    const digits = thresholdText.replace(/\D/g, '')
    setThresholdText(digits ? String(clampThreshold(parseInt(digits, 10))) : String(minListen))
  }, [thresholdText, minListen])

  const handleToggle = useCallback(
    (key: ModeKey) => (value: boolean) => {
      updateSetting({ [key]: value } as Partial<LX.AppSetting>)
    },
    []
  )

  const handleClear = useCallback(() => {
    void clearPlayStats().then(
      () => showToast(t('play_stats_cleared')),
      () => showToast(t('play_stats_read_failed'))
    )
  }, [t])

  const modes: Record<ModeKey, boolean> = {
    'playStats.enableOnline': enableOnline,
    'playStats.enableLocal': enableLocal,
    'playStats.enableWeb': enableWeb,
    'playStats.enableXiaoai': enableXiaoai,
  }

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingTop: s(12),
        paddingBottom: Math.max(bottomSafePadding, s(24)),
      }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <SectionCard title={t('play_stats_config_title')}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginTop: s(12) }}>
          <View style={{ flex: 1, paddingRight: s(10) }}>
            <Text size={13.5} color={c.fg} style={{ lineHeight: s(18) }}>
              {t('play_stats_config_threshold')}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingTop: s(1) }}>
            <TextInput
              value={thresholdText}
              onChangeText={handleThresholdChange}
              onFocus={handleThresholdFocus}
              onBlur={handleThresholdBlur}
              keyboardType="number-pad"
              maxLength={3}
              selectionColor={c.accent}
              style={{
                width: s(64),
                height: s(36),
                borderRadius: s(8),
                borderWidth: HAIR,
                borderColor: c.knob,
                backgroundColor: c.idle,
                color: c.fg,
                fontSize: s(14),
                fontWeight: '600',
                textAlign: 'center',
                fontVariant: ['tabular-nums'],
                paddingVertical: 0,
                paddingHorizontal: s(6),
              }}
            />
            <Text size={12.5} color={c.fg3} style={{ marginLeft: s(4) }}>
              s
            </Text>
          </View>
        </View>
      </SectionCard>

      <SectionCard title={t('play_stats_config_mode_title')}>
        <View style={{ marginTop: s(4) }}>
          {MODE_ITEMS.map((item) => (
            <ModeRow
              key={item.key}
              label={t(item.labelKey)}
              checked={modes[item.key]}
              onChange={handleToggle(item.key)}
            />
          ))}
        </View>
      </SectionCard>

      <SectionCard title={t('play_stats_clear')}>
        <Text color={c.fg3} size={13}>{t('play_stats_retention')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('play_stats_clear')}
          onPress={() => confirmRef.current?.setVisible(true)}
          style={({ pressed }) => ({
            height: s(44),
            marginTop: s(12),
            borderRadius: s(10),
            backgroundColor: hexAlpha(c.danger, pressed ? 0.2 : 0.12),
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <Text size={13.5} color={c.danger} style={{ fontWeight: '600' }}>
            {t('play_stats_clear')}
          </Text>
        </Pressable>
      </SectionCard>

      <ConfirmAlert
        ref={confirmRef}
        bgHide={false}
        title={t('play_stats_clear')}
        text={t('play_stats_clear_tip')}
        onConfirm={handleClear}
      />
    </ScrollView>
  )
})
