import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'
import { useBottomPlayerSafePadding } from '@/hooks/useBottomPlayerSafePadding'
import Text from '@/components/common/Text'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import { useI18n } from '@/lang'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { toast } from '@/utils/tools'
import { clearPlayStats } from '@/core/player/playStatsStore'
import Card from '../components/Card'
import { HAIR, Latin, MONO, Mono, SquareSwitch, fmtInt } from '../components/AkBits'

type CaptureLabel =
  | 'play_stats_config_mode_online'
  | 'play_stats_config_mode_local'
  | 'play_stats_config_mode_web'
  | 'play_stats_config_mode_xiaoai'

const CAPTURE_ROWS: {
  key:
    | 'playStats.enableOnline'
    | 'playStats.enableLocal'
    | 'playStats.enableWeb'
    | 'playStats.enableXiaoai'
  label: CaptureLabel
  desc: string
}[] = [
  {
    key: 'playStats.enableOnline',
    label: 'play_stats_config_mode_online',
    desc: 'ONLINE PLAYBACK',
  },
  { key: 'playStats.enableLocal', label: 'play_stats_config_mode_local', desc: 'LOCAL / IMPORTED' },
  { key: 'playStats.enableWeb', label: 'play_stats_config_mode_web', desc: 'WEB PLAYBACK' },
  { key: 'playStats.enableXiaoai', label: 'play_stats_config_mode_xiaoai', desc: 'XIAOAI SYNC' },
]

const SCHEMA_ROWS = [
  { key: 'source', type: 'LX.Source' },
  { key: 'playedAt', type: 'number' },
  { key: 'playTime', type: 'number (s)' },
  { key: 'quality', type: 'LX.Quality | null' },
]

export default memo(({ recordCount = 0 }: { recordCount?: number }) => {
  const { ak, s } = useAk()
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

  const handleToggle = useCallback(
    (key: keyof LX.AppSetting) => (value: boolean) => {
      updateSetting({ [key]: value } as Partial<LX.AppSetting>)
    },
    []
  )

  const handleClear = useCallback(() => {
    clearPlayStats()
    toast(t('play_stats_cleared'))
  }, [t])

  const step = (delta: number) => {
    const next = Math.max(1, Math.min(120, (Number(minListen) || 5) + delta))
    handleThreshold(String(next))
  }

  const values: Record<string, boolean> = {
    'playStats.enableOnline': enableOnline,
    'playStats.enableLocal': enableLocal,
    'playStats.enableWeb': enableWeb,
    'playStats.enableXiaoai': enableXiaoai,
  }

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ padding: s(11), paddingBottom: bottomSafePadding + s(11) }}
    >
      <Card
        latin="RECORD RULE"
        title={t('play_stats_config_title')}
        right={
          <Mono size={8} weight="600" color={ak.fgSubtle}>
            {'playStats.*'}
          </Mono>
        }
        style={{ marginBottom: s(9) }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, marginRight: s(10) }}>
            <Text size={12} color={ak.fg} style={{ fontWeight: '600' }}>
              {t('play_stats_config_threshold')}
            </Text>
            <Text size={9} color={ak.fgSubtle} style={{ marginTop: s(3), lineHeight: s(9) * 1.5 }}>
              {t('play_stats_config_threshold_desc')}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Pressable
              hitSlop={s(6)}
              onPress={() => {
                step(-1)
              }}
              style={{
                width: s(22),
                height: s(26),
                borderWidth: HAIR,
                borderColor: ak.borderStrong,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Mono size={12} weight="700" color={ak.fgMuted}>
                {'-'}
              </Mono>
            </Pressable>
            <TextInput
              value={thresholdText}
              onChangeText={handleThreshold}
              keyboardType="number-pad"
              style={{
                width: s(46),
                height: s(26),
                marginHorizontal: s(4),
                borderWidth: HAIR,
                borderColor: ak.borderStrong,
                color: ak.accent,
                textAlign: 'center',
                padding: 0,
                fontFamily: MONO,
                fontWeight: '800',
                fontSize: s(14),
              }}
            />
            <Mono size={8} weight="600" color={ak.fgSubtle} style={{ marginRight: s(6) }}>
              {'S'}
            </Mono>
            <Pressable
              hitSlop={s(6)}
              onPress={() => {
                step(1)
              }}
              style={{
                width: s(22),
                height: s(26),
                borderWidth: HAIR,
                borderColor: ak.borderStrong,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Mono size={12} weight="700" color={ak.fgMuted}>
                {'+'}
              </Mono>
            </Pressable>
          </View>
        </View>
      </Card>

      <Card
        latin="CAPTURE MODES"
        title={t('play_stats_config_mode_title')}
        right={<Latin size={8}>{'4 MODES'}</Latin>}
        style={{ marginBottom: s(9) }}
        bodyStyle={{ paddingTop: 0, paddingBottom: 0 }}
      >
        {CAPTURE_ROWS.map((row, index) => {
          const on = values[row.key]
          return (
            <View
              key={row.key}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: s(7),
                borderTopWidth: index === 0 ? 0 : HAIR,
                borderTopColor: ak.borderSubtle,
              }}
            >
              <View style={{ flex: 1, marginRight: s(9) }}>
                <Text size={12} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
                  {t(row.label)}
                </Text>
                <Latin size={7} style={{ marginTop: s(2) }}>
                  {row.desc}
                </Latin>
              </View>
              <Mono
                size={8}
                weight="700"
                color={on ? ak.accent : ak.fgSubtle}
                style={{ marginRight: s(7) }}
              >
                {on ? 'ON' : 'OFF'}
              </Mono>
              <SquareSwitch value={on} onChange={handleToggle(row.key)} label={t(row.label)} />
            </View>
          )
        })}
      </Card>

      <Card
        latin="STORAGE"
        title={t('play_stats_config_desc_title')}
        right={<Latin size={8}>{'LOCAL'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
          <Latin size={8} style={{ flex: 1 }}>
            {'RECORDS'}
          </Latin>
          <Mono size={16} weight="800" color={ak.accent}>
            {fmtInt(recordCount)}
          </Mono>
        </View>
        <Text size={9} color={ak.fgSubtle} style={{ marginTop: s(7), lineHeight: s(9) * 1.6 }}>
          {t('play_stats_config_desc_text')}
        </Text>
      </Card>

      <Card
        latin="DANGER ZONE"
        title={t('play_stats_clear')}
        right={<Latin size={8}>{'IRREVERSIBLE'}</Latin>}
        style={{ marginBottom: s(9) }}
      >
        <Pressable
          onPress={() => confirmRef.current?.setVisible(true)}
          style={{
            height: s(36),
            backgroundColor: ak.accent,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text size={13} color={ak.accentFg} style={{ fontWeight: '700' }}>
            {t('play_stats_clear')}
          </Text>
        </Pressable>
        <Text size={9} color={ak.fgSubtle} style={{ marginTop: s(7), lineHeight: s(9) * 1.6 }}>
          {t('play_stats_clear_tip')}
        </Text>
      </Card>

      <Card
        latin="RECORD SCHEMA"
        title={t('play_stats_config_desc_title')}
        right={<Latin size={8}>{'4 FIELDS'}</Latin>}
      >
        {SCHEMA_ROWS.map((row, index) => (
          <View
            key={row.key}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingVertical: s(4),
              borderTopWidth: index === 0 ? 0 : HAIR,
              borderTopColor: ak.borderSubtle,
            }}
          >
            <Mono size={9} weight="600" color={ak.fgMuted} style={{ flex: 1 }}>
              {row.key}
            </Mono>
            <Mono size={9} weight="600" color={ak.fg}>
              {row.type}
            </Mono>
          </View>
        ))}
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
