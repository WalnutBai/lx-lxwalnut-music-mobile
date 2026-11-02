import { type COMPONENT_IDS } from '@/config/constant'
import { useEffect, useState } from 'react'
import state, { type InitState } from './state'

export const useFontSize = () => {
  const [value, update] = useState(state.fontSize)

  useEffect(() => {
    global.state_event.on('fontSizeUpdated', update)
    return () => {
      global.state_event.off('fontSizeUpdated', update)
    }
  }, [])

  return value
}

export const useStatusbarHeight = () => {
  const [value, update] = useState(state.statusbarHeight)

  useEffect(() => {
    global.state_event.on('statusbarHeightUpdated', update)
    return () => {
      global.state_event.off('statusbarHeightUpdated', update)
    }
  }, [])

  return value
}

export const useComponentIds = () => {
  const [value, update] = useState(state.componentIds)

  useEffect(() => {
    global.state_event.on('componentIdsUpdated', update)
    return () => {
      global.state_event.off('componentIdsUpdated', update)
    }
  }, [])

  return value
}

const hasVisible = (visibleNames: COMPONENT_IDS[], ids: InitState['componentIds']) => {
  const names = ids.map((item) => item.name)
  return names.length == visibleNames.length ? visibleNames.every((n) => names.includes(n)) : false
}
export const usePageVisible = (
  visibleNames: COMPONENT_IDS[],
  onChange: (visible: boolean) => void
) => {
  useEffect(() => {
    let visible = hasVisible(visibleNames, state.componentIds)
    const handlecheck = (ids: InitState['componentIds']) => {
      const res = hasVisible(visibleNames, ids)
      // console.log(visible, res, res == visible)
      if (res == visible) return
      visible = res
      onChange(visible)
    }
    global.state_event.on('componentIdsUpdated', handlecheck)
    return () => {
      global.state_event.off('componentIdsUpdated', handlecheck)
    }
  }, [])
}

export const useAssertApiSupport = (source: LX.Source) => {
  const getSupported = () =>
    global.lx.qualityList[source] != null ||
    source == 'local' ||
    source == 'bilibili'
  const [value, update] = useState(getSupported)

  useEffect(() => {
    const handleUpdate = () => update(getSupported())

    global.state_event.on('apiSourceUpdated', handleUpdate)
    global.state_event.on('configUpdated', handleUpdate)
    return () => {
      global.state_event.off('apiSourceUpdated', handleUpdate)
      global.state_event.off('configUpdated', handleUpdate)
    }
  }, [source])

  return value
}

export const useNavActiveId = () => {
  const [value, update] = useState(state.navActiveId)

  useEffect(() => {
    global.state_event.on('navActiveIdUpdated', update)
    return () => {
      global.state_event.off('navActiveIdUpdated', update)
    }
  }, [])

  return value
}
export const usePlaylistTitle = () => {
  const [value, update] = useState(state.playlistTitle)

  useEffect(() => {
    global.state_event.on('playlistTitleUpdated', update)
    return () => {
      global.state_event.off('playlistTitleUpdated', update)
    }
  }, [])

  return value
}
export const useSettingDetailTitle = () => {
  const [value, update] = useState(global.lx.settingDetailTitle ?? state.settingDetailTitle)

  useEffect(() => {
    const handleUpdate = (title: string | null) => update(title)
    global.state_event.on('settingDetailTitleUpdated', handleUpdate)
    return () => global.state_event.off('settingDetailTitleUpdated', handleUpdate)
  }, [])

  return value
}

export const useBgPic = () => {
  const [value, update] = useState(state.bgPic)

  useEffect(() => {
    global.state_event.on('bgPicUpdated', update)
    return () => {
      global.state_event.off('bgPicUpdated', update)
    }
  }, [])

  return value
}

export const useSourceNames = () => {
  const [value, update] = useState(state.sourceNames)

  useEffect(() => {
    global.state_event.on('sourceNamesUpdated', update)
    return () => {
      global.state_event.off('sourceNamesUpdated', update)
    }
  }, [])

  return value
}

export const useFullscreenDetailCounts = () => {
  const [value, update] = useState(state.fullscreenDetailCounts)

  useEffect(() => {
    global.state_event.on('fullscreenDetailUpdated', update)
    update(state.fullscreenDetailCounts)
    return () => {
      global.state_event.off('fullscreenDetailUpdated', update)
    }
  }, [])

  return value
}

export const useHideHomeHeader = () => {
  const navId = useNavActiveId()
  const counts = useFullscreenDetailCounts()
  return (counts[navId] ?? 0) > 0
}
