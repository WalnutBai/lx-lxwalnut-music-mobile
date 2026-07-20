import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useHorizontalMode } from '@/utils/hooks'

import Vertical from './Vertical'
import Horizontal from './Horizontal'
import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'

export default ({ componentId }: { componentId: string }) => {
  const isHorizontalMode = useHorizontalMode()
  // 懒挂载：旋转到过的方向只挂载一次并常驻，旋转仅切换显隐（opacity/pointerEvents），
  // 避免整页 unmount/remount 导致的"旋转卡到爆炸"。Horizontal/Vertical 均为 memo 包裹且
  // props 恒定（componentId），旋转时不会重渲染，仅包裹层的显隐样式更新，JS 开销极小。
  const [mountedH, setMountedH] = useState(isHorizontalMode)
  const [mountedV, setMountedV] = useState(!isHorizontalMode)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
    if (isHorizontalMode) setMountedH(true)
    else setMountedV(true)
  }, [isHorizontalMode, componentId])

  return (
    <PageContent>
      <StatusBar />
      <View style={styles.root}>
        {mountedV && (
          <View
            style={[styles.layer, !isHorizontalMode ? styles.visible : styles.hidden]}
            pointerEvents={isHorizontalMode ? 'none' : 'auto'}
          >
            <Vertical componentId={componentId} />
          </View>
        )}
        {mountedH && (
          <View
            style={[styles.layer, isHorizontalMode ? styles.visible : styles.hidden]}
            pointerEvents={isHorizontalMode ? 'auto' : 'none'}
          >
            <Horizontal componentId={componentId} />
          </View>
        )}
      </View>
    </PageContent>
  )
}

const styles = createStyle({
  root: {
    flex: 1,
    position: 'relative',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  visible: {
    opacity: 1,
    zIndex: 1,
  },
  hidden: {
    opacity: 0,
    zIndex: 0,
  },
})
