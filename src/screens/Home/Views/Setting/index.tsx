import { useHorizontalMode } from '@/utils/hooks'
import Vertical from './Vertical'
import Horizontal from './Horizontal'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import { useCallback } from 'react'
import commonState from '@/store/common/state'
import { requestSettingDetailBack, setNavActiveId } from '@/core/common'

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

export default () => {
  const isHorizontalMode = useHorizontalMode()
  useBackHandler(
    useCallback(() => {
      if (commonState.componentIds.length > 1) return false
      if (
        commonState.navActiveId === 'nav_setting' &&
        (commonState.settingDetailTitle || global.lx.settingDetailActive)
      ) {
        requestSettingDetailBack()
        return true
      }
      if (commonState.navActiveId == 'nav_setting') {
        setNavActiveId(commonState.lastNavActiveId)
        return true
      }
      return false
    }, [])
  )

  return isHorizontalMode ? <Horizontal /> : <Vertical />
}
