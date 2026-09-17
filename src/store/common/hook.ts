import { type COMPONENT_IDS } from '@/config/constant'
import { isQishuiEnabled } from '@/core/qishui'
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
    source == 'bilibili' ||
    (source == 'qs' && isQishuiEnabled())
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
    // ⚠️ 订阅建立后立刻对齐一次store：
    // 组件在 render 阶段就把初始值读走了，而这次 commit 期间旧树的卸载/挂载副作用可能刚好
    // 改过这个标记（如窗口方向翻转换树、覆盖层卸载归还计数）。那次事件早于本次订阅，
    // 收不到的话本组件会永远停在旧快照上（典型表现：首页顶栏再也不显示）。
    update(state.fullscreenDetailCounts)
    return () => {
      global.state_event.off('fullscreenDetailUpdated', update)
    }
  }, [])

  return value
}

/**
 * 当前首页导航页是否有「整屏覆盖」的子页面打开（如歌单详情）。
 * 为真时首页顶栏需要隐藏：覆盖层只铺满导航页区域，顶栏若不隐藏就会压在覆盖层上方，
 * 页面看起来就不独立（歌手详情页是独立屏幕，天然不存在这个问题）。
 */
export const useHideHomeHeader = () => {
  const navId = useNavActiveId()
  const counts = useFullscreenDetailCounts()
  return (counts[navId] ?? 0) > 0
}
