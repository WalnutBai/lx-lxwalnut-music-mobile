import { forwardRef, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useAk } from '../../prts/useAk'

type Side = 'local' | 'remote'
type Choices = Record<string, Side>

interface Conflict {
  id: string
  group?: string
  title: string
  local: string
  remote: string
  localMissing?: boolean
  remoteMissing?: boolean
  hint?: string
}

interface Props {
  pending: Conflict[]
  revision: number
  disabled: boolean
  onApply: (choices: Choices, revision: number) => void
}

const SIDES = ['local', 'remote'] as const

export const collectConflictSelection = (pending: Conflict[], choices: Choices) => {
  const groups = new Map<string, Conflict[]>()
  for (const conflict of pending) {
    const key = conflict.group ?? conflict.id
    const group = groups.get(key)
    if (group) group.push(conflict)
    else groups.set(key, [conflict])
  }

  const selection: Choices = Object.create(null)
  const selected: Array<{ key: string; title: string }> = []
  let remainingPlaylists = 0
  for (const [key, group] of groups) {
    const remaining = group.filter(({ id, localMissing, remoteMissing }) => {
      const side = choices[id]
      return side === 'local' ? !!localMissing : side !== 'remote' || !!remoteMissing
    }).length
    if (key === 'playlists' || key === 'lists') remainingPlaylists = remaining
    if (remaining) continue
    for (const { id } of group) selection[id] = choices[id]
    selected.push({ key, title: group[0].title })
  }

  return { selection, selected, remainingPlaylists }
}

export default forwardRef<ConfirmAlertType, Props>(({ pending, revision, disabled, onApply }, ref) => {
  const { ak, s } = useAk()
  const t = useI18n()
  const [picks, setPicks] = useState<{ revision: number; choices: Choices }>()
  const [expanded, setExpanded] = useState<{ revision: number; id: string }>()
  const choices = picks?.revision === revision ? picks.choices : undefined
  const { selection, selected, remainingPlaylists } = useMemo(
    () => collectConflictSelection(pending, choices ?? {}),
    [pending, choices]
  )

  return (
    <ConfirmAlert
      ref={ref}
      title={t('setting_sync_webdav_conflict_title')}
      cancelText={t('setting_sync_webdav_conflict_later')}
      confirmText={t('setting_sync_webdav_conflict_apply')}
      disabledConfirm={disabled || !selected.length}
      onConfirm={() => {
        if (!disabled && selected.length) onApply(selection, revision)
      }}
      onHide={() => {
        setPicks(undefined)
        setExpanded(undefined)
      }}
    >
      {remainingPlaylists ? (
        <Text size={13} color={ak.fgSecondary} style={{ marginBottom: s(8) }}>
          {t('setting_sync_webdav_playlist_choices_remaining', { count: remainingPlaylists })}
        </Text>
      ) : null}
      {pending.map((conflict) => {
        const isExpanded = expanded?.revision === revision && expanded.id === conflict.id
        const hasDetail = (conflict.local + conflict.remote).length > 40 ||
          conflict.local.includes('\n') || conflict.remote.includes('\n')
        return (
          <View
            key={conflict.id}
            style={{
              marginBottom: s(12),
              gap: s(4),
              borderBottomWidth: s(1),
              borderBottomColor: ak.borderSubtle,
              paddingBottom: s(8),
            }}
          >
            <Text size={14} color={ak.fg} style={{ fontWeight: '600' }}>
              {conflict.title}
            </Text>
            {SIDES.map((side) => {
              const checked = choices?.[conflict.id] === side
              const unavailable = side === 'remote' ? conflict.remoteMissing : conflict.localMissing
              const label = t(side === 'local' ? 'setting_sync_webdav_conflict_local' : 'setting_sync_webdav_conflict_remote')
              return (
                <Pressable
                  key={side}
                  accessibilityRole="radio"
                  accessibilityState={{ checked, disabled: disabled || unavailable === true }}
                  disabled={disabled || unavailable === true}
                  onPress={() => setPicks((current) => ({
                    revision,
                    choices: {
                      ...((current?.revision === revision && current.choices) || {}),
                      [conflict.id]: side,
                    },
                  }))}
                  style={{
                    minHeight: s(40),
                    paddingHorizontal: s(8),
                    paddingVertical: s(7),
                    gap: s(8),
                    flexDirection: 'row',
                    alignItems: 'center',
                    borderRadius: s(8),
                    backgroundColor: checked ? ak.accentSubtle : ak.surface2,
                    opacity: unavailable ? 0.55 : 1,
                  }}
                >
                  <Text color={checked ? ak.accent : ak.fgSecondary} size={13}>
                    {checked ? '●' : '○'} {label}
                  </Text>
                  <Text
                    color={ak.fg}
                    size={13}
                    numberOfLines={isExpanded ? undefined : 1}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    {unavailable ? t('setting_sync_webdav_conflict_missing') : conflict[side]}
                  </Text>
                </Pressable>
              )
            })}
            {hasDetail ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: isExpanded }}
                onPress={() => setExpanded(isExpanded ? undefined : { id: conflict.id, revision })}
                hitSlop={s(6)}
                style={{ alignSelf: 'flex-start', paddingVertical: s(4) }}
              >
                <Text size={12} color={ak.accent}>
                  {t(isExpanded ? 'setting_sync_webdav_conflict_collapse' : 'setting_sync_webdav_conflict_expand')}
                </Text>
              </Pressable>
            ) : null}
            {conflict.hint ? <Text size={12} color={ak.fgSecondary}>{conflict.hint}</Text> : null}
          </View>
        )
      })}
      {selected.length ? (
        <Text color={ak.fgSecondary} size={12} style={{ marginBottom: s(8) }}>
          {t('setting_sync_webdav_conflict_scope', {
            items: selected.map(({ key, title }) => (
              key === 'playlists' ? t('setting_backup_option_lists') : title
            )).join('、'),
          })}
        </Text>
      ) : null}
    </ConfirmAlert>
  )
})
