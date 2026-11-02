import { useEffect, useState } from 'react'
import state from './state'

export const useVersionInfo = () => {
  const [info, setInfo] = useState(state.versionInfo)

  useEffect(() => {
    global.state_event.on('versionInfoUpdated', setInfo)
    return () => {
      global.state_event.off('versionInfoUpdated', setInfo)
    }
  }, [])

  return info
}

export const useVersionDownloadProgressUpdated = () => {
  const [status, setStatus] = useState(state.progress)

  useEffect(() => {
    global.state_event.on('versionDownloadProgressUpdated', setStatus)
    return () => {
      global.state_event.off('versionDownloadProgressUpdated', setStatus)
    }
  }, [])

  return status
}

export const useVersionInfoIgnoreVersionUpdated = () => {
  const [version, setVersion] = useState(state.ignoreVersion)

  useEffect(() => {
    global.state_event.on('versionInfoIgnoreVersionUpdated', setVersion)
    return () => {
      global.state_event.off('versionInfoIgnoreVersionUpdated', setVersion)
    }
  }, [])

  return version
}

//   useEffect(() => {
//     global.state_event.on('mylistToggled', setId)
//       global.state_event.off('mylistToggled', setId)
//     }
//   }, [])

//   useEffect(() => {
//       void getListMusics(activeListId).then(setList)
//     }
//       void getListMusics(state.activeListId).then(setList)
//     }
//     global.state_event.on('mylistToggled', handleToggle)
//     global.app_event.on('myListMusicUpdate', handleChange)

//     handleToggle(state.activeListId)

//       global.state_event.off('mylistToggled', handleToggle)
//       global.app_event.off('myListMusicUpdate', handleChange)
//     }
//   }, [])
