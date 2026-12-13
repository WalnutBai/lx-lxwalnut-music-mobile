import { memo } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Text from '@/components/common/Text'
import { updateSetting } from '@/core/common'
import { setDesktopLyricColor } from '@/core/desktopLyric'
import { useSettingValue } from '@/store/setting/hook'
import { useAk } from '@/screens/Home/Views/Setting/prts'

const THEMES = [
  ['#08e664', 'rgba(0,0,0,0.6)'],
  ['#fffa12', 'rgba(0,0,0,0.6)'],
  ['#019ce4', 'rgba(0,0,0,0.6)'],
  ['#ff1222', 'rgba(0,0,0,0.6)'],
  ['#ef6976', 'rgba(0,0,0,0.6)'],
  ['#c851d4', 'rgba(0,0,0,0.6)'],
  ['#ffa600', 'rgba(0,0,0,0.6)'],
  ['#000000', '#ffffff'],
  ['#ffffff', 'rgba(0,0,0,0.6)'],
] as const

export default memo(({ last = false }: { last?: boolean }) => {
  const { ak, s } = useAk()
  const playedColor = useSettingValue('desktopLyric.style.lyricPlayedColor')
  const current = playedColor.toLowerCase()

  const apply = (color: readonly [string, string]) => {
    void setDesktopLyricColor(null, color[0], color[1]).then(() => {
      updateSetting({
        'desktopLyric.style.lyricPlayedColor': color[0],
        'desktopLyric.style.lyricShadowColor': color[1],
      })
    })
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingLeft: s(12),
        paddingRight: s(12),
        paddingVertical: s(10),
        borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: ak.borderSubtle,
      }}
    >
      <View
        style={{
          width: s(2),
          height: s(26),
          marginRight: s(9),
          backgroundColor: ak.accent,
        }}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', marginBottom: s(7) }}>
          <Text
            size={9}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{
              fontFamily: 'monospace',
              fontWeight: '700',
              letterSpacing: s(9) * 0.12,
            }}
          >
            COLOR
          </Text>
          <View style={{ flex: 1 }} />
          <Text
            size={10}
            color={ak.fgMuted}
            style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(10) * 0.06 }}
          >
            {current.toUpperCase()}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {THEMES.map((color) => {
            const active = current === color[0]
            return (
              <Pressable
                key={color[0]}
                onPress={() => {
                  apply(color)
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={color[0]}
                style={{
                  width: s(28),
                  height: s(28),
                  marginRight: s(7),
                  marginBottom: s(4),
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: active ? s(2) : StyleSheet.hairlineWidth,
                  borderColor: active ? ak.accent : ak.border,
                }}
              >
                <View
                  style={{
                    width: s(20),
                    height: s(20),
                    backgroundColor: color[0],
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: color[0] === '#ffffff' ? ak.borderStrong : 'rgba(0,0,0,0.40)',
                  }}
                />
              </Pressable>
            )
          })}
        </View>
      </View>
    </View>
  )
})
