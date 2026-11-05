import { useHorizontalMode } from '@/utils/hooks'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { memo, useCallback } from 'react'
import commonState from '@/store/common/state'
import { requestSettingDetailBack, setNavActiveId } from '@/core/common'
import { isHomeOnTop } from '../../Vertical/v3BackNav'

export type SettingScreenIds =
  | 'basic'
  | 'source_manage'
  | 'sound'
  | 'player'
  | 'search'
  | 'list'
  | 'sync'
  | 'backup'
  | 'other'
  | 'version'
  | 'about'

export default memo(() => {
  const isHorizontalMode = useHorizontalMode()
  useBackHandler(
    useCallback(() => {
      // branch-level log, so a fired handler never leaves "which branch ran?" unanswered
      const nav = commonState.navActiveId
      const settingDetail = Boolean(commonState.settingDetailTitle || global.lx.settingDetailActive)
      if (__DEV__) {
        console.log(
          `[Setting.back] ── 入口 nav=${nav} 栈顶OK=${isHomeOnTop()} 栈=[${commonState.componentIds
            .map((c) => `${c.name}:${c.id}`)
            .join(',')}] settingDetailTitle=${JSON.stringify(
            commonState.settingDetailTitle
          )} settingDetailActive=${Boolean((global as any).lx.settingDetailActive)}`
        )
      }

      if (!isHomeOnTop()) {
        if (__DEV__) console.log('[Setting.back] 👉 让位（栈顶不是首页）→ false')
        return false
      }
      if (nav === 'nav_setting' && settingDetail) {
        if (__DEV__) console.log('[Setting.back] 👉 分支1 设置子页退层 → true')
        requestSettingDetailBack()
        return true
      }
      if (nav == 'nav_setting') {
        if (__DEV__) console.log('[Setting.back] 👉 分支2 设置页退到上一个 nav → true')
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }
      if (__DEV__) console.log('[Setting.back] 👉 分支3 当前不是设置页 → false')
      return false
    }, []),
    'Setting'
  )

  return isHorizontalMode ? <Horizontal /> : <Vertical />
})
