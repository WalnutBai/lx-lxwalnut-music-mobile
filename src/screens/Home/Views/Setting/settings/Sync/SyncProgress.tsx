import { memo, useEffect } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import type { WebDAVSyncProgress } from '@/core/sync/webdavSync'
import { useAk } from '../../prts/useAk'
import { AK_SHAPE } from '../../prts/tokens'

const LABEL_KEYS = {
  lists: 'setting_backup_option_lists',
  playStats: 'setting_backup_option_play_stats',
  settings: 'setting_sync_webdav_system_settings',
  userApis: 'setting_sync_webdav_custom_sources',
  themes: 'setting_backup_option_themes',
  images: 'setting_backup_option_images',
  cookies: 'setting_backup_option_cookies',
} as const

const Spinner = memo(({ size }: { size: number }) => {
  const { ak } = useAk()
  const rotate = useSharedValue(0)

  useEffect(() => {
    rotate.value = withRepeat(
      withTiming(360, { duration: 900, easing: Easing.linear, reduceMotion: ReduceMotion.System }),
      -1,
      false,
    )
    return () => { cancelAnimation(rotate) }
  }, [rotate])

  const spin = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value}deg` }],
  }))

  return (
    <Animated.View
      style={[
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: Math.max(1.5, size * 0.14),
          borderColor: ak.borderSubtle,
          borderTopColor: ak.accent,
          borderRightColor: ak.accentMuted,
        },
        spin,
      ]}
    />
  )
})

export default memo(({ progress }: { progress: WebDAVSyncProgress }) => {
  const t = useI18n()
  const { ak, s } = useAk()
  const total = progress.domains.length
  const nodeSize = s(16)
  const labelOf = (domain: string) => t(LABEL_KEYS[domain as keyof typeof LABEL_KEYS] ?? 'setting_sync_webdav_syncing')

  return (
    <View
      style={{
        marginTop: s(8),
        paddingHorizontal: s(10),
        paddingVertical: s(8),
        borderRadius: s(AK_SHAPE.radiusCard),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: ak.borderSubtle,
        backgroundColor: ak.surface,
      }}
    >
      {progress.domains.map((domain, index) => {
        const result = progress.results[domain]
        const isCurrent = progress.current === domain && !result
        const isDone = result?.ok === true
        const isFailed = result?.ok === false
        const isLast = index === total - 1
        const name = labelOf(domain)
        const pendingCount = Math.max(0, progress.total - progress.done)
        return (
          <View key={domain} style={{ flexDirection: 'row' }}>
            <View style={{ width: s(18), alignItems: 'center' }}>
              <View style={{ height: s(20), justifyContent: 'center' }}>
                {isDone ? (
                  <View
                    style={{
                      width: nodeSize,
                      height: nodeSize,
                      borderRadius: nodeSize / 2,
                      backgroundColor: ak.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text size={10} color={ak.accentFg} style={{ fontWeight: '700' }}>✓</Text>
                  </View>
                ) : isFailed ? (
                  <View
                    style={{
                      width: nodeSize,
                      height: nodeSize,
                      borderRadius: nodeSize / 2,
                      backgroundColor: ak.danger,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text size={10} color="#ffffff" style={{ fontWeight: '700' }}>✕</Text>
                  </View>
                ) : isCurrent ? (
                  <Spinner size={nodeSize} />
                ) : (
                  <View
                    style={{
                      width: nodeSize,
                      height: nodeSize,
                      borderRadius: nodeSize / 2,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: ak.borderStrong,
                    }}
                  />
                )}
              </View>
              {isLast ? null : (
                <View
                  style={{
                    flex: 1,
                    width: StyleSheet.hairlineWidth,
                    backgroundColor: isDone ? ak.accentMuted : isFailed ? ak.danger : ak.borderSubtle,
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0, marginLeft: s(8), paddingTop: s(1), paddingBottom: isLast ? 0 : s(6) }}>
              {isDone ? (
                <Text size={12} color={ak.fgSecondary} numberOfLines={1}>
                  {t('setting_sync_webdav_item_done', { name })}
                </Text>
              ) : isFailed ? (
                <>
                  <Text size={12} color={ak.danger} style={{ fontWeight: '600' }} numberOfLines={1}>
                    {t('setting_sync_webdav_item_failed', { name })}
                  </Text>
                  {result.reason ? (
                    <Text size={10} color={ak.fgSecondary} style={{ marginTop: s(2) }}>
                      {result.reason}
                    </Text>
                  ) : null}
                </>
              ) : isCurrent ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text size={12} color={ak.fg} style={{ flex: 1, fontWeight: '700' }} numberOfLines={1}>
                      {t('setting_sync_webdav_item_syncing', { name })}
                    </Text>
                    {progress.total > 0 ? (
                      <Text size={11} color={ak.fgSecondary}>
                        {`${progress.done}/${progress.total}`}
                      </Text>
                    ) : null}
                  </View>
                  {progress.total > 0 ? (
                    <Text size={10} color={ak.fgSubtle} style={{ marginTop: s(2) }}>
                      {t('setting_sync_webdav_item_counts', { done: progress.done, pending: pendingCount })}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Text size={12} color={ak.fgSubtle} numberOfLines={1}>
                  {name}
                </Text>
              )}
            </View>
          </View>
        )
      })}
    </View>
  )
})
