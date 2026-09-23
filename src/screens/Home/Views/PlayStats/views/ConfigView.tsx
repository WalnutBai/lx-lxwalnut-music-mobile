// 统计配置 tab：自定义统计阈值、不统计的播放模式、清空统计、统计说明
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, TouchableOpacity, View, TextInput, Switch } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { createStyle, toast } from '@/utils/tools'
import { clearPlayStats } from '@/core/player/playStatsStore'
import Card from '../components/Card'

const MODE_ITEMS: { key: keyof LX.AppSetting; labelKey: string }[] = [
  { key: 'playStats.enableOnline', labelKey: 'play_stats_config_mode_online' },
  { key: 'playStats.enableLocal', labelKey: 'play_stats_config_mode_local' },
  { key: 'playStats.enableWeb', labelKey: 'play_stats_config_mode_web' },
  { key: 'playStats.enableXiaoai', labelKey: 'play_stats_config_mode_xiaoai' },
]

const ModeRow = memo(({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => {
  const theme = useTheme()
  return (
    <View style={styles.modeRow}>
      <Text size={14} style={styles.modeLabel}>
        {label}
      </Text>
      <Text size={12} color={theme['c-primary-font']}>
        {checked ? 'ON' : 'OFF'}
      </Text>
      <Switch
        value={checked}
        onValueChange={onChange}
        trackColor={{ true: theme['c-primary'], false: theme['c-600'] }}
      />
    </View>
  )
})

export default memo(() => {
  const theme = useTheme()
  const t = useI18n()
  const bottomSafePadding = useBottomPlayerSafePadding()
  const minListen = useSettingValue('playStats.minListenSeconds')
  const enableOnline = useSettingValue('playStats.enableOnline')
  const enableLocal = useSettingValue('playStats.enableLocal')
  const enableWeb = useSettingValue('playStats.enableWeb')
  const enableXiaoai = useSettingValue('playStats.enableXiaoai')
  const confirmRef = useRef<ConfirmAlertType>(null)
  const [thresholdText, setThresholdText] = useState(String(minListen))

  useEffect(() => {
    setThresholdText(String(minListen))
  }, [minListen])

  const handleThreshold = useCallback((text: string) => {
    setThresholdText(text)
    const digits = text.replace(/\D/g, '')
    if (digits === '') return
    const n = Math.max(1, Math.min(120, parseInt(digits, 10)))
    updateSetting({ 'playStats.minListenSeconds': n })
  }, [])

  const handleToggle = useCallback((key: keyof LX.AppSetting) => (value: boolean) => {
    updateSetting({ [key]: value } as Partial<LX.AppSetting>)
  }, [])

  const handleClear = useCallback(() => {
    clearPlayStats()
    toast(t('play_stats_cleared'))
  }, [t])

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomSafePadding }]}>
      <Card title={t('play_stats_config_title')}>
        <View style={styles.threshold}>
          <View style={styles.thresholdLabel}>
            <Text size={13}>{t('play_stats_config_threshold')}</Text>
            <Text size={11} color={theme['c-font-label']} style={styles.thresholdTip}>
              {t('play_stats_config_threshold_desc')}
            </Text>
          </View>
          <View style={styles.thresholdInputBox}>
            <TextInput
              value={thresholdText}
              onChangeText={handleThreshold}
              keyboardType="number-pad"
              style={{ ...styles.thresholdInput, color: theme['c-primary-font'], borderColor: theme['c-600'] }}
            />
            <Text size={12} color={theme['c-font-label']}>
              s
            </Text>
          </View>
        </View>
      </Card>

      <Card title={t('play_stats_config_mode_title')} desc={t('play_stats_config_mode_note')}>
        <ModeRow label={t('play_stats_config_mode_online')} checked={enableOnline} onChange={handleToggle('playStats.enableOnline')} />
        <ModeRow label={t('play_stats_config_mode_local')} checked={enableLocal} onChange={handleToggle('playStats.enableLocal')} />
        <ModeRow label={t('play_stats_config_mode_web')} checked={enableWeb} onChange={handleToggle('playStats.enableWeb')} />
        <ModeRow label={t('play_stats_config_mode_xiaoai')} checked={enableXiaoai} onChange={handleToggle('playStats.enableXiaoai')} />
      </Card>

      <Card title={t('play_stats_clear')}>
        <TouchableOpacity style={styles.clearBtn} onPress={() => confirmRef.current?.setVisible(true)}>
          <Text size={13} color={theme['c-primary-font']}>
            {t('play_stats_clear')}
          </Text>
        </TouchableOpacity>
      </Card>

      <Card title={t('play_stats_config_desc_title')}>
        <Text size={12} color={theme['c-font-label']}>
          {t('play_stats_config_desc_text')}
        </Text>
      </Card>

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

const styles = createStyle({
  scroll: {
    flex: 1,
  },
  scrollContent: {},
  threshold: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  thresholdLabel: {
    flex: 1,
    paddingRight: 10,
  },
  thresholdTip: {
    marginTop: 3,
  },
  thresholdInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thresholdInput: {
    width: 64,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderRadius: 6,
    textAlign: 'center',
    marginRight: 4,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
  },
  modeLabel: {
    flex: 1,
  },
  clearBtn: {
    marginTop: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
})