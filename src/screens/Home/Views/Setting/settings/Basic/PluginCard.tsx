import { memo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import UpstreamIcon, { type UpstreamIconName } from '@/components/common/UpstreamIcon'
import Switch from '@/components/common/Switch'
import CheckBox from '@/components/common/CheckBox'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { createStyle, tipDialog } from '@/utils/tools'

interface ActionProps {
  icon: UpstreamIconName
  label: string
  onPress: () => void
}

const ActionBtn = ({ icon, label, onPress }: ActionProps) => {
  const theme = useTheme()
  return (
    <TouchableOpacity
      style={styles.action}
      onPress={onPress}
      activeOpacity={0.6}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <UpstreamIcon name={icon} size={14} color={theme['c-font-label']} />
      <Text size={12} color={theme['c-font-label']} style={styles.actionText}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

interface PluginCardProps {
  name: string
  version: string
  author: string
  description: string
  homepage: string
  active: boolean
  statusLabel: string
  allowShowUpdateAlert: boolean
  onActiveChange: (active: boolean) => void
  onAllowUpdateAlertChange: (enabled: boolean) => void
  onShare: () => void
  onUninstall: () => void
  onExport: () => void
}

export default memo(
  ({
    name,
    version,
    author,
    description,
    homepage,
    active,
    statusLabel,
    allowShowUpdateAlert,
    onActiveChange,
    onAllowUpdateAlertChange,
    onShare,
    onUninstall,
    onExport,
  }: PluginCardProps) => {
    const theme = useTheme()
    // 卡片面统一：与侧栏 / 我的 / 搜索热门·历史 / 设置分组同一个玻璃纱
    const surface = useSurface()
    const t = useI18n()

    const versionText = version ? (/^\d/.test(version) ? `v${version}` : version) : ''

    const showDescription = () => {
      if (!description) return
      void tipDialog({ title: name, message: description, btnText: t('ok') })
    }

    return (
      <View
        style={[
          styles.card,
          {
            // 玻璃纱卡面（全站统一）：原来用的是主题实色面 `c-surface`，比别处浅一档
            backgroundColor: surface.surface,
            borderColor: surface.border,
          },
        ]}
      >
        <View style={styles.header}>
          <Text size={15} numberOfLines={1} style={styles.name}>
            {name}
          </Text>
          {description ? (
            <TouchableOpacity
              onPress={showDescription}
              style={styles.helpBtn}
              accessibilityRole="button"
              accessibilityLabel={description}
            >
              <Icon name="help" size={13} color={theme['c-font-label']} />
            </TouchableOpacity>
          ) : null}
          <Switch value={active} onChange={onActiveChange} />
        </View>
        <View style={styles.meta}>
          {versionText ? (
            <Text size={12} color={theme['c-font-label']}>
              {t('plugin_card_version', { version: versionText })}
            </Text>
          ) : null}
          {author ? (
            <Text size={12} color={theme['c-font-label']} numberOfLines={1} style={styles.author}>
              {t('plugin_card_author', { author })}
            </Text>
          ) : null}
          {statusLabel ? (
            <Text size={12} color={theme['c-font-label']} style={styles.status}>
              {statusLabel}
            </Text>
          ) : null}
        </View>
        <View style={styles.switchRow}>
          <CheckBox
            check={allowShowUpdateAlert}
            label={t('user_api_allow_show_update_alert')}
            onChange={onAllowUpdateAlertChange}
            size={0.7}
          />
        </View>
        <View style={styles.actions}>
          <ActionBtn
            icon="trash-outline"
            label={t('plugin_card_uninstall')}
            onPress={onUninstall}
          />
          <ActionBtn icon="arrow-down-tray" label={t('plugin_card_export')} onPress={onExport} />
          {homepage ? (
            <ActionBtn icon="share" label={t('plugin_card_share')} onPress={onShare} />
          ) : null}
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  card: {
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: {
    flex: 1,
    fontWeight: '600',
  },
  helpBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  author: {
    marginLeft: 16,
    flexShrink: 1,
  },
  status: {
    marginLeft: 6,
  },
  switchRow: {
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 16,
    rowGap: 8,
    marginTop: 4,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  actionText: {
    marginLeft: 5,
  },
})
