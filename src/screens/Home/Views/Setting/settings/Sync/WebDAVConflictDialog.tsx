import { forwardRef, memo, useCallback, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'

import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useAk } from '../../prts/useAk'
import { useWindowSize } from '@/utils/hooks'
import themes from '@/theme/themes/themes'
import { groupTitle, rowTitle, formatConflictValue } from './conflictPresentation'
import type { WebDAVConflictRow as Conflict } from '@/core/sync/webdavSharedState'
import { filterWebDAVSettingSelections, isWebDAVIgnoreItem } from '@/core/sync/syncHelpers'
import AkButton from '../../prts/AkButton'

const themeNames = Object.fromEntries(themes.map(({ id, name }) => [id, name]))

type Side = 'local' | 'remote'
type Choices = Record<string, Side>

interface Props {
  pending: Conflict[]
  revision: number
  disabled: boolean
  onApply: (choices: Choices, revision: number) => void
  onIgnore?: (id: string, revision: number) => Promise<{ revision: number; preserve: boolean; remaining: string[] } | undefined>
  onClose?: () => void
}

const SIDES = ['local', 'remote'] as const
type Translate = ReturnType<typeof useI18n>
type Palette = ReturnType<typeof useAk>['ak']
type Scale = ReturnType<typeof useAk>['s']

interface ConflictItemProps {
  groupKey: string
  conflict: Conflict
  selected?: Side
  disabled: boolean
  expanded: boolean
  canIgnore: boolean
  ak: Palette
  s: Scale
  t: Translate
  onPick: (id: string, side: Side) => void
  onToggleExpand: (id: string) => void
  onIgnore: (id: string) => void
}

const ConflictItem = memo(({
  groupKey, conflict, selected, disabled, expanded, canIgnore, ak, s, t, onPick, onToggleExpand, onIgnore,
}: ConflictItemProps) => {
  const title = rowTitle(groupKey, conflict.id, conflict.title, t)
  const values = useMemo(() => ({
    local: formatConflictValue(conflict.id, conflict.local, t, themeNames, conflict.remote),
    remote: formatConflictValue(conflict.id, conflict.remote, t, themeNames, conflict.local),
  }), [conflict.id, conflict.local, conflict.remote, t])
  const wholeGroup = conflict.id === groupKey || conflict.id === 'themes:pack'
  const hasDetail = !wholeGroup && ((values.local + values.remote).length > 40 ||
    values.local.includes('\n') || values.remote.includes('\n'))
  return (
    <View
      style={{
        marginBottom: s(12),
        gap: s(4),
      }}
    >
      {title ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text size={14} color={ak.fg} style={{ fontWeight: '600', flex: 1 }}>{title}</Text>
          {canIgnore ? (
            <AkButton size="sm" variant="ghost" disabled={disabled} onPress={() => { onIgnore(conflict.id) }}>
              {t('setting_sync_webdav_ignore')}
            </AkButton>
          ) : null}
        </View>
      ) : null}
      {SIDES.map((side) => {
        const checked = selected === side
        const unavailable = side === 'remote' ? conflict.remoteMissing : conflict.localMissing
        const label = t(side === 'local' ? 'setting_sync_webdav_conflict_local' : 'setting_sync_webdav_conflict_remote')
        return (
          <Pressable
            key={side}
            accessibilityRole="radio"
            accessibilityState={{ checked, disabled: disabled || unavailable === true }}
            disabled={disabled || unavailable === true}
            onPress={() => { onPick(conflict.id, side) }}
            style={{
              minHeight: s(40),
              paddingHorizontal: s(8),
              paddingVertical: s(7),
              gap: s(8),
              flexDirection: wholeGroup ? 'column' : 'row',
              alignItems: wholeGroup ? 'stretch' : 'center',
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
              numberOfLines={wholeGroup || expanded ? undefined : 1}
              style={{ flex: wholeGroup ? undefined : 1, minWidth: 0 }}
            >
              {unavailable ? t('setting_sync_webdav_conflict_missing') : values[side]}
            </Text>
          </Pressable>
        )
      })}
      {hasDetail ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => { onToggleExpand(conflict.id) }}
          hitSlop={s(6)}
          style={{ alignSelf: 'flex-start', paddingVertical: s(4) }}
        >
          <Text size={12} color={ak.accent}>
            {t(expanded ? 'setting_sync_webdav_conflict_collapse' : 'setting_sync_webdav_conflict_expand')}
          </Text>
        </Pressable>
      ) : null}
      {conflict.hint ? <Text size={12} color={ak.fgSecondary}>{conflict.hint}</Text> : null}
    </View>
  )
})

export const groupConflicts = (pending: Conflict[]) => {
  const groups = new Map<string, Conflict[]>()
  for (const conflict of pending) {
    const key = conflict.group ?? conflict.id
    const group = groups.get(key)
    if (group) group.push(conflict)
    else groups.set(key, [conflict])
  }

  return groups
}

export const collectConflictSelection = (pending: Conflict[], choices: Choices) => {
  const groups = groupConflicts(pending)
  const selection: Choices = Object.create(null)
  const selected: Array<{ key: string; title: string; count?: number }> = []
  let remainingPlaylists = 0
  let incompleteProfile = false
  for (const [key, group] of groups) {
    let picked = group.filter(({ id, localMissing, remoteMissing }) => {
      const side = choices[id]
      return side === 'local' ? !localMissing : side === 'remote' && !remoteMissing
    })
    if (key === 'settings') {
      const accepted = filterWebDAVSettingSelections(group, picked)
      incompleteProfile = accepted.length !== picked.length
      picked = accepted
    }
    const remaining = group.length - picked.length
    if (key === 'playlists' || key === 'lists') remainingPlaylists = remaining
    const byField = key === 'settings' || key === 'themes'
    if (!picked.length || (remaining && !byField)) continue
    for (const { id } of picked) selection[id] = choices[id]
    selected.push({ key, title: group[0].title, ...(byField && remaining ? { count: picked.length } : {}) })
  }

  return { groups, selection, selected, remainingPlaylists, incompleteProfile }
}

export default forwardRef<ConfirmAlertType, Props>(({ pending, revision, disabled, onApply, onIgnore, onClose }: Props, ref) => {
  const { ak, s } = useAk()
  const { width } = useWindowSize()
  const dialogWidth = `${Math.min(88, s(420) / width * 100)}%` as const
  const t = useI18n()
  const [picks, setPicks] = useState<{ revision: number; choices: Choices }>()
  const [expanded, setExpanded] = useState<{ revision: number; id: string }>()
  const choices = picks?.revision === revision ? picks.choices : undefined
  const { groups, selection, selected, remainingPlaylists, incompleteProfile } = useMemo(
    () => collectConflictSelection(pending, choices ?? {}),
    [pending, choices]
  )
  const handlePick = useCallback((id: string, side: Side) => {
    setPicks((current) => ({
      revision,
      choices: {
        ...((current?.revision === revision && current.choices) || {}),
        [id]: side,
      },
    }))
  }, [revision])
  const handleToggleExpand = useCallback((id: string) => {
    setExpanded((current) => current?.revision === revision && current.id === id ? undefined : { id, revision })
  }, [revision])
  const handleIgnore = useCallback((id: string) => {
    if (!onIgnore) return
    void onIgnore(id, revision).then((result) => {
      if (!result?.preserve) return
      setPicks((current) => current?.revision === revision ? {
        revision: result.revision,
        choices: Object.fromEntries(Object.entries(current.choices).filter(([itemId]) => result.remaining.includes(itemId))),
      } : current)
    })
  }, [onIgnore, revision])

  return (
    <ConfirmAlert
      ref={ref}
      width={dialogWidth}
      title={t('setting_sync_webdav_conflict_title')}
      cancelText={t('setting_sync_webdav_conflict_later')}
      confirmText={t(disabled ? 'setting_sync_webdav_syncing' : 'setting_sync_webdav_conflict_apply')}
      disabledConfirm={disabled || !selected.length}
      onConfirm={() => {
        if (!disabled && selected.length) onApply(selection, revision)
      }}
      onHide={() => {
        setPicks(undefined)
        setExpanded(undefined)
        onClose?.()
      }}
    >
      <View style={{ paddingLeft: s(6), paddingRight: s(10) }}>
        {remainingPlaylists ? (
          <Text size={13} color={ak.fgSecondary} style={{ marginBottom: s(8) }}>
            {t('setting_sync_webdav_playlist_choices_remaining', { count: remainingPlaylists })}
          </Text>
        ) : null}
        {incompleteProfile ? (
          <Text size={13} color={ak.fgSecondary} style={{ marginBottom: s(8) }}>
            {t('setting_sync_webdav_profile_choices_required')}
          </Text>
        ) : null}
        {[...groups].map(([key, group]) => (
          <View key={key} style={{ marginBottom: s(12), borderBottomWidth: s(1), borderBottomColor: ak.borderSubtle, paddingBottom: s(8) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(8) }}>
              <Text size={16} color={ak.fg} style={{ fontWeight: '700', flex: 1 }}>
                {groupTitle(key, group[0].title, t)}
              </Text>
              {group.length > 1 ? (
                <Text size={12} color={ak.fgSecondary}>{t('setting_sync_webdav_group_count', { count: group.length })}</Text>
              ) : null}
            </View>
            {group.map((conflict) => (
              <ConflictItem
                key={conflict.id}
                groupKey={key}
                conflict={conflict}
                selected={choices?.[conflict.id]}
                disabled={disabled}
                expanded={expanded?.revision === revision && expanded.id === conflict.id}
                canIgnore={!!onIgnore && isWebDAVIgnoreItem(conflict.id)}
                ak={ak}
                s={s}
                t={t}
                onPick={handlePick}
                onToggleExpand={handleToggleExpand}
                onIgnore={handleIgnore}
              />
            ))}
          </View>
        ))}
        {selected.length ? (
          <Text color={ak.fgSecondary} size={12} style={{ marginBottom: s(8) }}>
            {t('setting_sync_webdav_conflict_scope', {
              items: selected.map(({ key, title, count }) => (
                groupTitle(key, title, t) + (count === undefined ? '' : `（${t('setting_sync_webdav_group_count', { count })}）`)
              )).join('、'),
            })}
          </Text>
        ) : null}
      </View>
    </ConfirmAlert>
  )
})
