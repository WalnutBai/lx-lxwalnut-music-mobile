import { memo, useState, useMemo } from 'react'
import { View } from 'react-native'

import Progress from '@/components/player/ProgressBar'
import Status from './Status'
import { useProgress } from '@/store/player/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useBufferProgress } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import { usePlayerForeground } from '@/screens/PlayDetail/usePlayerInk'

// const FONT_SIZE = 13

const PlayTimeCurrent = ({ timeStr }: { timeStr: string }) => {
  // console.log(timeStr)
  return <Text color={usePlayerForeground()}>{timeStr}</Text>
}

const PlayTimeMax = memo(({ timeStr }: { timeStr: string }) => {
  return <Text color={usePlayerForeground()}>{timeStr}</Text>
})

export default () => {
  const { maxPlayTimeStr, nowPlayTimeStr, progress, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const foreground = usePlayerForeground()
  const [dragState, setDragState] = useState<{ isDraging: boolean; dragProgress: number }>({ isDraging: false, dragProgress: 0 })

  const displayTimeStr = useMemo(() => {
    if (dragState.isDraging) {
      return formatPlayTime2(dragState.dragProgress * maxPlayTime)
    }
    return nowPlayTimeStr
  }, [dragState, maxPlayTime, nowPlayTimeStr])

  // console.log('render playInfo')

  return (
    <>
      <View style={styles.progress}>
        <Progress
          progress={progress}
          duration={maxPlayTime}
          buffered={buffered}
          onDragChange={setDragState}
          activeColorOverride={foreground}
        />
      </View>
      <View style={styles.info}>
        <PlayTimeCurrent timeStr={displayTimeStr} />
        <View style={styles.status}>
          <Status />
        </View>
        <PlayTimeMax timeStr={maxPlayTimeStr} />
      </View>
    </>
  )
}

const styles = createStyle({
  progress: {
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: 'column',
    justifyContent: 'center',
  },
  info: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    // alignItems: 'center',
    // backgroundColor: '#ccc',
  },
  status: {
    flexGrow: 1,
    flexShrink: 1,
    paddingLeft: 10,
    paddingRight: 10,
  },
})
