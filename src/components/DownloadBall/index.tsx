import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import * as Progress from 'react-native-progress'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useMeasuredPlayerBarHeight } from '@/store/playerBarMetrics'
import { COMPONENT_IDS, PLAYER_BAR_SAFE_HEIGHT } from '@/config/constant'
import { createStyle } from '@/utils/tools'
import { navigations } from '@/navigation'
import commonState from '@/store/common/state'
import DownloadTask = LX.Download.DownloadTask

export default memo(() => {
  const theme = useTheme()
  const [isVisible, setIsVisible] = useState(false)
  const [activeTasks, setActiveTasks] = useState<Map<string, DownloadTask>>(new Map())
  const scale = useSharedValue(0)
  const measuredPlayerHeight = useMeasuredPlayerBarHeight()
  const floatingBottomMargin = useSettingValue('player.floatingPlayerBottomMargin') ?? 0
  const isFixedBottomPlayer = useSettingValue('player.isFixedBottomPlayer')

  const barHeight = isFixedBottomPlayer
    ? PLAYER_BAR_SAFE_HEIGHT
    : Math.max(measuredPlayerHeight, 0)
  const bottomOffset = barHeight + Math.max(floatingBottomMargin, 0) + 12

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }))

  const { totalProgress, isCompleted } = useMemo(() => {
    if (activeTasks.size === 0) return { totalProgress: 0, isCompleted: true }

    let currentProgress = 0
    for (const task of activeTasks.values()) {
      currentProgress += task.progress.percent
    }
    const totalProgress = currentProgress / activeTasks.size

    const allFinished = Array.from(activeTasks.values()).every(
      (t) => t.status === 'completed' || t.status === 'error'
    )

    return { totalProgress, isCompleted: allFinished }
  }, [activeTasks])

  useEffect(() => {
    const handleTaskAdd = (task: LX.Download.DownloadTask) => {
      if (!isVisible) {
        setIsVisible(true)
        scale.value = withSpring(1)
      }
      setActiveTasks((prev) => new Map(prev).set(task.id, task))
    }

    const handleProgressUpdate = ({
      id,
      progress,
    }: {
      id: string
      progress: LX.Download.DownloadTask['progress']
    }) => {
      setActiveTasks((prev) => {
        if (!prev.has(id)) return prev
        const newTasks = new Map(prev)
        const task = newTasks.get(id)!
        newTasks.set(id, { ...task, progress })
        return newTasks
      })
    }

    const handleStatusUpdate = ({
      id,
      status,
    }: {
      id: string
      status: LX.Download.DownloadTask['status']
    }) => {
      setActiveTasks((prev) => {
        if (!prev.has(id)) return prev
        const newTasks = new Map(prev)
        const task = newTasks.get(id)!
        newTasks.set(id, { ...task, status })
        return newTasks
      })
    }

    global.app_event.on('download_task_add', handleTaskAdd)
    global.app_event.on('download_progress_update', handleProgressUpdate)
    global.app_event.on('download_status_update', handleStatusUpdate)

    return () => {
      global.app_event.off('download_task_add', handleTaskAdd)
      global.app_event.off('download_progress_update', handleProgressUpdate)
      global.app_event.off('download_status_update', handleStatusUpdate)
    }
  }, [isVisible, scale])

  useEffect(() => {
    if (isVisible && isCompleted && activeTasks.size > 0) {
      scale.value = withSequence(
        withTiming(1.2, { duration: 200 }),
        withTiming(1, { duration: 200 })
      )
    }
  }, [isCompleted, isVisible, activeTasks.size, scale])

  const dismiss = useCallback(() => {
    setIsVisible(false)
    setActiveTasks(new Map())
  }, [])

  const handlePress = () => {
    scale.value = withTiming(
      0,
      { duration: 300, easing: Easing.inOut(Easing.ease) },
      (finished) => {
        if (finished) runOnJS(dismiss)()
      }
    )
    const homeId = commonState.componentIds.find((c) => c.name === COMPONENT_IDS.home)?.id
    const targetId = homeId ?? commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (targetId) void navigations.pushDownloadManagerScreen(targetId).catch(() => {})
  }

  if (!isVisible) return null

  const themeVars = theme as unknown as Record<string, string | undefined>
  const doneColor = themeVars['c-success'] ?? theme['c-primary']

  return (
    <Animated.View style={[styles.container, { bottom: bottomOffset }, animatedStyle]}>
      <TouchableOpacity onPress={handlePress}>
        <Progress.Circle
          size={50}
          progress={totalProgress}
          showsText={false}
          color={isCompleted ? doneColor : theme['c-primary']}
          unfilledColor="rgba(0,0,0,0.2)"
          borderWidth={0}
          thickness={3}
        />
        <View style={styles.iconContainer}>
          <Icon
            name={isCompleted ? 'checkbox-marked' : 'download-2'}
            size={22}
            color={isCompleted ? doneColor : theme['c-primary-font-active']}
          />
        </View>
      </TouchableOpacity>
    </Animated.View>
  )
})

const styles = createStyle({
  container: {
    position: 'absolute',
    right: 15,
    zIndex: 100,
  },
  iconContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
  },
})
