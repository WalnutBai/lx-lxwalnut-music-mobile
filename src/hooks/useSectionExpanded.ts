import { useCallback, useEffect, useRef, useState } from 'react'

import settingAction from '@/store/setting/action'
import { useSettingValue } from '@/store/setting/hook'

type SectionId = keyof LX.AppSetting['common.sectionExpandedStatus']

/**
 * Collapse state of one settings section, persisted in `common.sectionExpandedStatus`.
 *
 * Same semantics as `Section` / `SubTitle`:
 * - default is expanded when the key is absent (`?? true`);
 * - the stored value is pulled once on mount (`Section` initialises, `SubTitle` syncs once);
 * - toggling writes the whole status object, so every other section keeps its own value.
 *
 * A missing `sectionId` means "not collapsible": always expanded, `toggle` is a no-op.
 */
export default function useSectionExpanded(sectionId?: SectionId) {
  const status = useSettingValue('common.sectionExpandedStatus')
  const [expanded, setExpanded] = useState(() => (sectionId ? (status[sectionId] ?? true) : true))
  const initializedRef = useRef(false)

  useEffect(() => {
    if (!sectionId || initializedRef.current) return
    initializedRef.current = true
    const stored = status[sectionId] ?? true
    if (stored !== expanded) setExpanded(stored)
  }, [sectionId])

  const toggle = useCallback(() => {
    if (!sectionId) return
    const next = !expanded
    setExpanded(next)
    settingAction.updateSetting({
      'common.sectionExpandedStatus': { ...status, [sectionId]: next },
    })
  }, [expanded, sectionId, status])

  return [expanded, toggle] as const
}
