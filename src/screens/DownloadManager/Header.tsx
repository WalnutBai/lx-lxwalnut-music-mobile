import { memo, useCallback, useMemo } from 'react'
import { View, TouchableOpacity } from 'react-native'
import { Icon } from '@/components/common/Icon'
import { pop } from '@/navigation'
import Text from '@/components/common/Text'
import { useStatusbarHeight } from '@/store/common/hook'
import { createStyle, toast } from '@/utils/tools'
import { scaleSizeH } from '@/utils/pixelRatio'
import { HEADER_HEIGHT as _HEADER_HEIGHT } from '@/config/constant'
import { useI18n } from '@/lang'
import { useDownloadTasks } from '@/store/download/hook'
import { pauseAllTasks, resumeAllTasks, clearPendingTasks } from '@/core/download'

const HEADER_HEIGHT = scaleSizeH(_HEADER_HEIGHT)

export default memo(({ componentId }: { componentId: string }) => {
  const t = useI18n()
  const statusBarHeight = useStatusbarHeight()
  const tasks = useDownloadTasks()
  const back = () => {
    void pop(componentId)
  }

  const hasActive = useMemo(
    () => tasks.some((t) => t.status === 'downloading' || t.status === 'waiting'),
    [tasks]
  )
  const hasResumable = useMemo(
    () => tasks.some((t) => t.status === 'paused' || t.status === 'error'),
    [tasks]
  )
  const canClearQueue = useMemo(
    () =>
      tasks.some(
        (task) => task.status === 'waiting' || task.status === 'paused' || task.status === 'error'
      ),
    [tasks]
  )

  // 两个按钮互斥：有正在下载/等待的活跃任务时只显示「全部暂停」；
  // 没有活跃任务、且存在可恢复任务时才显示「全部继续」。杜绝两个同时出现。
  const canPauseAll = hasActive
  const canResumeAll = !hasActive && hasResumable

  const handlePauseAll = useCallback(() => {
    if (!canPauseAll) {
      toast(t('download_all_pause_empty'))
      return
    }
    pauseAllTasks()
  }, [canPauseAll, t])

  const handleResumeAll = useCallback(() => {
    if (!canResumeAll) {
      toast(t('download_all_resume_empty'))
      return
    }
    resumeAllTasks()
  }, [canResumeAll, t])

  // 仅存在等待、暂停或失败任务时显示，与 clearPendingTasks 的实际清理范围一致。
  const handleClearQueue = useCallback(() => {
    clearPendingTasks()
  }, [])

  return (
    <View style={{ height: HEADER_HEIGHT + statusBarHeight, paddingTop: statusBarHeight }}>
      <View style={styles.container}>
        <TouchableOpacity onPress={back} style={{ ...styles.button, width: HEADER_HEIGHT }}>
          <Icon name="chevron-left" size={18} />
        </TouchableOpacity>
        <Text numberOfLines={1} size={16} style={styles.title}>
          下载管理
        </Text>
        <View style={styles.rightButtons}>
          {canClearQueue && (
            <TouchableOpacity activeOpacity={0.7} onPress={handleClearQueue} style={styles.button}>
              <Icon name="remove" size={18} />
              <Text size={14} style={{ marginLeft: 4 }}>
                {t('download_clear_queue')}
              </Text>
            </TouchableOpacity>
          )}
          {canPauseAll && (
            <TouchableOpacity activeOpacity={0.7} onPress={handlePauseAll} style={styles.button}>
              <Icon name="pause" size={18} />
              <Text size={14} style={{ marginLeft: 4 }}>
                {t('download_all_pause')}
              </Text>
            </TouchableOpacity>
          )}
          {canResumeAll && (
            <TouchableOpacity activeOpacity={0.7} onPress={handleResumeAll} style={styles.button}>
              <Icon name="play" size={18} />
              <Text size={14} style={{ marginLeft: 4 }}>
                {t('download_all_resume')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  )
})

const styles = createStyle({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    height: '100%',
  },
  button: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
    height: HEADER_HEIGHT,
  },
  title: {
    flex: 1,
    textAlign: 'center',
  },
  rightButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    minWidth: HEADER_HEIGHT,
  },
})
