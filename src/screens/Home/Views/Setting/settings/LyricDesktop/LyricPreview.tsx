import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useAk } from '../../prts/useAk'

const STAGE_H = 112
const TRACK_PCT = 36

const ALIGN = {
  left: 'left',
  center: 'center',
  right: 'right',
} as const

const V_ALIGN = {
  top: 'flex-start',
  center: 'center',
  bottom: 'flex-end',
} as const

const Chip = memo(({ label, value }: { label: string; value: string }) => {
  const { ak, s } = useAk()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
      <Text
        size={8}
        color={ak.fgSubtle}
        style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(8) * 0.12 }}
      >
        {label}
      </Text>
      <Text
        size={9}
        color={ak.fgSecondary}
        numberOfLines={1}
        style={{
          marginLeft: s(3),
          fontFamily: 'monospace',
          fontWeight: '700',
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  )
})

export default memo(() => {
  const { ak, s } = useAk()
  const t = useI18n()

  const enable = useSettingValue('desktopLyric.enable')
  const lock = useSettingValue('desktopLyric.isLock')
  const single = useSettingValue('desktopLyric.isSingleLine')
  const fontSize = useSettingValue('desktopLyric.style.fontSize')
  const alpha = useSettingValue('desktopLyric.style.opacity')
  const width = useSettingValue('desktopLyric.width')
  const maxLineNum = useSettingValue('desktopLyric.maxLineNum')
  const playedColor = useSettingValue('desktopLyric.style.lyricPlayedColor')
  const posX = useSettingValue('desktopLyric.textPosition.x')
  const posY = useSettingValue('desktopLyric.textPosition.y')

  const fade = useSharedValue(enable ? 1 : 0.28)

  useEffect(() => {
    fade.value = withTiming(enable ? 1 : 0.28, { duration: 180 })
  }, [enable, fade])

  const barStyle = useAnimatedStyle(() => ({ opacity: fade.value }))

  const size = Math.round(12 + ((Math.min(500, Math.max(100, fontSize)) - 100) / 400) * 7)
  const shown = single ? 1 : Math.min(3, Math.max(1, maxLineNum))
  const barWidth = Math.max(36, Math.min(100, width))
  const lineOpacity = Math.min(1, Math.max(0.15, alpha / 100))

  return (
    <View
      style={{
        marginBottom: s(10),
        padding: s(11),
        backgroundColor: ak.tile,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: ak.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View
          style={{
            width: s(5),
            height: s(5),
            backgroundColor: enable ? ak.accent : ak.borderStrong,
          }}
        />
        <Text
          size={12}
          color={ak.fg}
          numberOfLines={1}
          style={{ marginLeft: s(7), fontWeight: '700', letterSpacing: s(12) * 0.02 }}
        >
          {t('setting_lyric_desktop_preview_title')}
        </Text>
        <View style={{ flexGrow: 1 }} />
        <Text
          size={8}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(8) * 0.16,
            textTransform: 'uppercase',
          }}
        >
          live
        </Text>
      </View>

      <View
        style={{
          height: s(STAGE_H),
          marginTop: s(9),
          paddingTop: s(10),
          paddingBottom: s(20),
          backgroundColor: ak.surface3,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          overflow: 'hidden',
          justifyContent: V_ALIGN[posY],
        }}
      >
        <View style={{ alignItems: 'center' }}>
          <Animated.View
            style={[
              barStyle,
              {
                width: `${barWidth}%`,
                paddingHorizontal: s(11),
                paddingVertical: s(8),
                backgroundColor: ak.tile,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.border,
              },
            ]}
          >
            <View style={{ opacity: lineOpacity }}>
              <Text
                size={size}
                numberOfLines={1}
                style={{
                  color: playedColor,
                  fontWeight: '600',
                  letterSpacing: s(size) * 0.01,
                  textAlign: ALIGN[posX],
                }}
              >
                {t('setting_lyric_desktop_preview_current')}
              </Text>
              <Text
                size={Math.max(8, Math.round(size * 0.82))}
                numberOfLines={1}
                style={{
                  display: shown >= 2 ? 'flex' : 'none',
                  marginTop: s(3),
                  color: playedColor,
                  opacity: 0.55,
                  fontWeight: '600',
                  textAlign: ALIGN[posX],
                }}
              >
                {t('setting_lyric_desktop_preview_next')}
              </Text>
              <Text
                size={Math.max(8, Math.round(size * 0.74))}
                numberOfLines={1}
                style={{
                  display: shown >= 3 ? 'flex' : 'none',
                  marginTop: s(2),
                  color: playedColor,
                  opacity: 0.32,
                  fontWeight: '600',
                  textAlign: ALIGN[posX],
                }}
              >
                {t('setting_lyric_desktop_preview_next')}
              </Text>
            </View>

            {lock ? (
              <View
                style={{
                  position: 'absolute',
                  right: s(6),
                  top: s(6),
                  paddingHorizontal: s(4),
                  paddingVertical: s(2),
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: ak.accent,
                  backgroundColor: ak.tile,
                }}
              >
                <Text
                  size={7}
                  color={ak.accent}
                  style={{
                    fontFamily: 'monospace',
                    fontWeight: '700',
                    letterSpacing: s(7) * 0.14,
                  }}
                >
                  LOCK
                </Text>
              </View>
            ) : null}
          </Animated.View>
        </View>

        {enable ? null : (
          <View
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <View
              style={{
                paddingHorizontal: s(9),
                paddingVertical: s(5),
                backgroundColor: ak.surface,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.border,
              }}
            >
              <Text
                size={9}
                color={ak.fgMuted}
                style={{
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(9) * 0.12,
                }}
              >
                {t('setting_lyric_desktop_preview_off')}
              </Text>
            </View>
          </View>
        )}

        <View
          style={{
            position: 'absolute',
            left: s(10),
            right: s(10),
            bottom: s(7),
            flexDirection: 'row',
            alignItems: 'center',
          }}
        >
          <Text
            size={8}
            color={ak.fgSubtle}
            style={{ fontFamily: 'monospace', fontWeight: '700', fontVariant: ['tabular-nums'] }}
          >
            0:42
          </Text>
          <View
            style={{
              flexGrow: 1,
              height: s(2),
              marginHorizontal: s(7),
              backgroundColor: ak.border,
            }}
          >
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: `${TRACK_PCT}%`,
                height: s(2),
                backgroundColor: ak.accent,
              }}
            />
            <View
              style={{
                position: 'absolute',
                left: `${TRACK_PCT}%`,
                top: -s(4),
                width: s(2),
                height: s(10),
                backgroundColor: ak.accent,
              }}
            />
          </View>
          <Text
            size={8}
            color={ak.fgSubtle}
            style={{ fontFamily: 'monospace', fontWeight: '700', fontVariant: ['tabular-nums'] }}
          >
            3:18
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(9) }}>
        <Chip label="SIZE" value={String(fontSize)} />
        <View
          style={{
            width: StyleSheet.hairlineWidth,
            height: s(9),
            backgroundColor: ak.border,
            marginHorizontal: s(8),
          }}
        />
        <Chip label="ALPHA" value={`${alpha}%`} />
        <View
          style={{
            width: StyleSheet.hairlineWidth,
            height: s(9),
            backgroundColor: ak.border,
            marginHorizontal: s(8),
          }}
        />
        <Chip label="LINES" value={String(single ? 1 : maxLineNum)} />
        <View
          style={{
            width: StyleSheet.hairlineWidth,
            height: s(9),
            backgroundColor: ak.border,
            marginHorizontal: s(8),
          }}
        />
        <Chip label="W" value={`${width}%`} />
      </View>
    </View>
  )
})
