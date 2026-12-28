import { memo, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useI18n } from '@/lang'
import { getWebDAVIgnoreItems } from '@/core/sync/syncHelpers'
import { playDetailProfileShadowKeys } from '@/core/playDetailProfile'
import Input from '@/components/common/Input'
import Text from '@/components/common/Text'
import AkCheck from '../../prts/AkCheck'
import { useAk } from '../../prts/useAk'
import { groupTitle, rowTitle } from './conflictPresentation'

interface Props {
  ignored: string[]
  disabled: boolean
  onChange: (id: string, ignored: boolean) => void
}

export default memo(({ ignored, disabled, onChange }: Props) => {
  const t = useI18n()
  const { s, ak } = useAk()
  const [query, setQuery] = useState('')
  const [onlyIgnored, setOnlyIgnored] = useState(false)
  const items = useMemo(() => getWebDAVIgnoreItems(), [])
  const selected = new Set(ignored)
  const profileIgnored = selected.has('settings:playDetail.profiles')
  const search = query.trim().toLowerCase()
  const groups = (['settings', 'themes'] as const).map(group => ({
    group,
    items: items.filter(id => id.startsWith(group + ':'))
      .map(id => ({ id, label: rowTitle(group, id, id, t) }))
      .filter(({ id, label }) => (!onlyIgnored || selected.has(id)) && label.toLowerCase().includes(search)),
  })).filter(group => group.items.length)

  return (
    <View style={{ paddingLeft: s(6), paddingRight: s(10), gap: s(8) }}>
      <Text size={12} color={ak.fgSecondary}>{t('setting_sync_webdav_ignore_help')}</Text>
      <View style={{ height: s(40), borderWidth: s(1), borderColor: ak.border, paddingHorizontal: s(8) }}>
        <Input
          value={query}
          onChangeText={setQuery}
          clearBtn
          placeholder={t('setting_sync_webdav_ignore_search')}
          accessibilityLabel={t('setting_sync_webdav_ignore_search')}
          placeholderTextColor={ak.fgSubtle}
          style={{ height: s(36) }}
        />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(12), paddingVertical: s(6) }}>
        <AkCheck value={onlyIgnored} onChange={setOnlyIgnored} />
        <Pressable onPress={() => setOnlyIgnored(value => !value)} style={{ flex: 1 }}>
          <Text color={ak.fg}>{t('setting_sync_webdav_ignore_only')}</Text>
        </Pressable>
      </View>
      {groups.length ? groups.map(({ group, items: rows }) => (
        <View key={group}>
          <Text size={14} color={ak.fgSecondary} style={{ fontWeight: '600', marginBottom: s(4) }}>
            {groupTitle(group, group, t)}
          </Text>
          {rows.map(({ id, label }) => {
            const covered = profileIgnored && id.startsWith('settings:') && playDetailProfileShadowKeys.has(id.slice(9))
            const checked = covered || selected.has(id)
            const locked = disabled || covered
            return (
              <View key={id} style={{ minHeight: s(40), paddingVertical: s(6), flexDirection: 'row', alignItems: 'center', gap: s(12) }}>
                <AkCheck value={checked} disabled={locked} onChange={value => onChange(id, value)} />
                <Pressable disabled={locked} onPress={() => onChange(id, !checked)} style={{ flex: 1, minWidth: 0 }}>
                  <Text color={ak.fg}>{label}</Text>
                  {covered ? <Text size={11} color={ak.fgSecondary}>{t('setting_sync_webdav_ignore_profile')}</Text> : null}
                </Pressable>
              </View>
            )
          })}
        </View>
      )) : (
        <Text size={13} color={ak.fgSecondary} style={{ paddingVertical: s(12), textAlign: 'center' }}>
          {t(onlyIgnored && !search ? 'setting_sync_webdav_ignore_empty' : 'setting_sync_webdav_ignore_no_match')}
        </Text>
      )}
    </View>
  )
})
