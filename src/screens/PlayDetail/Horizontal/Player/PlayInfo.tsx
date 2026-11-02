import { memo, useState, useMemo } from 'react'
import { StyleSheet, View } from 'react-native'

import Progress from '@/components/player/Progress'
import Status from './Status'
import { useProgress } from '@/store/player/hook'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import { useBufferProgress } from '@/plugins/player'
import { formatPlayTime2 } from '@/utils/common'
import usePageScale from '../usePageScale'
import useDynamicBgInk from '../../useDynamicBgInk'

// const FONT_SIZE = 13

const PlayTimeCurrent = ({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  // console.log(timeStr)
  const dynamicInk = useDynamicBgInk()
  return <Text color={dynamicInk ?? theme['c-500']}>{timeStr}</Text>
}

const PlayTimeMax = memo(({ timeStr }: { timeStr: string }) => {
  const theme = useTheme()
  const dynamicInk = useDynamicBgInk()
  return <Text color={dynamicInk ?? theme['c-500']}>{timeStr}</Text>
})

export default () => {
  const theme = useTheme()
  const dynamicInk = useDynamicBgInk()
  const { maxPlayTimeStr, nowPlayTimeStr, progress, maxPlayTime } = useProgress()
  const buffered = useBufferProgress()
  const [dragState, setDragState] = useState<{ isDraging: boolean; dragProgress: number }>({ isDraging: false, dragProgress: 0 })
  const { s } = usePageScale()

  const displayTimeStr = useMemo(() => {
    if (dragState.isDraging) {
      return formatPlayTime2(dragState.dragProgress * maxPlayTime)
    }
    return nowPlayTimeStr
  }, [dragState, maxPlayTime, nowPlayTimeStr])
  // console.log('render playInfo')

  return (
    <View style={{ ...styles.container, height: s(26), marginVertical: s(5), paddingVertical: s(2), paddingHorizontal: s(5) }}>
      <View style={{ ...styles.status, paddingRight: s(5) }}>
        <Status />
      </View>
      <View style={{ flexGrow: 0, flexShrink: 0, flexDirection: 'row' }}>
        <PlayTimeCurrent timeStr={displayTimeStr} />
        <Text color={dynamicInk ?? theme['c-500']}> / </Text>
        <PlayTimeMax timeStr={maxPlayTimeStr} />
      </View>
      <View style={[StyleSheet.absoluteFill, styles.progress]}>
        <Progress
          progress={progress}
          duration={maxPlayTime}
          buffered={buffered}
          onDragChange={setDragState}
          activeColorOverride={dynamicInk}
        />
      </View>
    </View>
  )
}

const styles = createStyle({
  container: {
    // marginLeft: 15,
    marginVertical: 5,
    height: 26,
    // flex: 1,
    paddingVertical: 2,
    paddingHorizontal: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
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
    paddingRight: 5,
  },
})
// const styles = createStyle({
//   container: {
//     flex: 1,
//     // height: 16,
//     // flexGrow: 0,
//     // flexShrink: 0,
//     // flexDirection: 'column',
//     // justifyContent: 'center',
//     // alignItems: 'center',
//     // marginBottom: -1,
//     // backgroundColor: '#ccc',
//     // overflow: 'hidden',
//     // height:
//     // position: 'absolute',
//     // width: '100%',
//     // top: 0,
//     paddingVertical: 2,
//     paddingHorizontal: 5,
//     flexDirection: 'row',
//     alignItems: 'center',
//     justifyContent: 'space-between',
//   },
//   progress: {
//     paddingVertical: 2,
//     zIndex: 100,
//   },
//   status: {
//     flexGrow: 1,
//     flexShrink: 1,
//     paddingRight: 5,
//   },
// })
