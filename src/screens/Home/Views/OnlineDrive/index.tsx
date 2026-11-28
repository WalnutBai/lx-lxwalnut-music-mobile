import { memo, useEffect, useState } from 'react'
import { getLastDriveNavId } from '@/core/common'
import type { NAV_ID_Type } from '@/config/constant'
import OneDrive from '../OneDrive'
import WebDAV from '../WebDAV'

export default memo(() => {
  const [activeNavId, setActiveNavId] = useState(getLastDriveNavId)

  useEffect(() => {
    const handleNavIdUpdate = (id: NAV_ID_Type) => {
      if (id === 'nav_onedrive' || id === 'nav_webdav') setActiveNavId(id)
    }
    global.state_event.on('navActiveIdUpdated', handleNavIdUpdate)
    return () => global.state_event.off('navActiveIdUpdated', handleNavIdUpdate)
  }, [])

  return activeNavId === 'nav_webdav' ? <WebDAV /> : <OneDrive />
})
