import { memo, useMemo, useCallback, useState, useEffect } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import ProgressBar from '@/components/player/ProgressBar'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { dateFormat, sizeFormate } from '@/utils/common'
import { resumeTask, retryTask, retryUploadTask } from '@/core/download'

export default memo(
  ({
    task: initialTask,
    onRemove,
  }: {
    task: LX.Download.DownloadTask
    onRemove: (id: string) => void
  }) => {
    const theme = useTheme()
    const [task, setTask] = useState(initialTask)
    const errorColor = theme['c-600']

    useEffect(() => {
      const handleProgressUpdate = ({
        id,
        progress,
      }: {
        id: string
        progress: LX.Download.DownloadTask['progress']
      }) => {
        if (id === task.id) {
          setTask((prevTask) => ({ ...prevTask, progress }))
        }
      }

      const handleStatusUpdate = ({
        id,
        status,
        errorMsg,
      }: {
        id: string
        status: LX.Download.DownloadTask['status']
        errorMsg?: string
      }) => {
        if (id === task.id) {
          setTask((prevTask) => ({ ...prevTask, status, errorMsg }))
        }
      }
      const handleMetadataUpdate = ({
        id,
        metadataStatus,
      }: {
        id: string
        metadataStatus: LX.Download.DownloadTask['metadataStatus']
      }) => {
        if (id === task.id) {
          setTask((prevTask) => ({ ...prevTask, metadataStatus }))
        }
      }
      const handleQualityUpdate = ({ id, quality }: { id: string; quality: LX.Quality }) => {
        if (id === task.id && quality) {
          setTask((prevTask) => ({ ...prevTask, quality }))
        }
      }
      global.app_event.on('download_progress_update', handleProgressUpdate)
      global.app_event.on('download_status_update', handleStatusUpdate)
      global.app_event.on('download_metadata_update', handleMetadataUpdate)
      global.app_event.on('download_quality_update', handleQualityUpdate)

      setTask(initialTask)

      return () => {
        global.app_event.off('download_progress_update', handleProgressUpdate)
        global.app_event.off('download_status_update', handleStatusUpdate)
        global.app_event.off('download_metadata_update', handleMetadataUpdate)
        global.app_event.off('download_quality_update', handleQualityUpdate)
      }
    }, [task.id, initialTask])

    const hasMetaError = useMemo(
      () => Object.values(task.metadataStatus ?? {}).includes('fail'),
      [task.metadataStatus]
    )

    const handleRetry = useCallback(() => {
      // 上传失败但本地已下载好 → 直接重新上传；否则重新下载
      if (task.status === 'error' && task.target && task.target !== 'local' && task.localFilePath) {
        retryUploadTask(task.id)
      } else {
        retryTask(task.id)
      }
    }, [task.id, task.status, task.target, task.localFilePath])

    const handleResume = useCallback(() => {
      void resumeTask(task.id)
    }, [task.id])

    const renderStatus = () => {
      if (task.isRemoteSynced) {
        return (
          <Text size={12} color={theme['c-font-label']}>
            由其他设备同步或导入的下载记录
          </Text>
        )
      }

      switch (task.status) {
        case 'downloading':
          return (
            <View>
              <ProgressBar progress={task.progress.percent} duration={1} buffered={0} />
              <View style={styles.progressDetails}>
                <Text size={10} color={theme['c-font-label']}>
                  {sizeFormate(task.progress.downloaded)} / {sizeFormate(task.progress.total)}
                </Text>
                <Text size={10} color={theme['c-font-label']}>
                  {task.progress.speed}
                </Text>
              </View>
            </View>
          )
        case 'completed': {
          const statusMap: Record<string, string> = {
            local: '已下载到本地',
            onedrive: '已上传到 OneDrive',
            webdav: '已上传 WebDAV',
            wycloud: task.wyCloudResult === 'imported' ? '已导入网易云盘' : '已上传到网易云盘',
          }
          const label = statusMap[task.target ?? 'local'] || '已完成'
          return (
            <Text size={12} color={theme['c-primary']}>
              {label}
            </Text>
          )
        }
        case 'error':
          return (
            <Text size={12} color={errorColor} numberOfLines={1}>
              {task.errorMsg || '下载失败'}
            </Text>
          )
        case 'paused':
          return (
            <Text size={12} color={theme['c-font-label']}>
              已中断，可继续下载
            </Text>
          )
        case 'waiting':
          return (
            <Text size={12} color={theme['c-font-label']}>
              等待中...
            </Text>
          )
        default:
          return null
      }
    }

    const renderMetadataStatus = () => (
      <View style={styles.metadataContainer}>
        <View style={styles.metaItem}>
          <Icon
            name={
              task.metadataStatus.tags === 'success'
                ? 'checkbox-marked'
                : task.metadataStatus.tags === 'fail'
                  ? 'close'
                  : 'checkbox-blank-outline'
            }
            color={
              task.metadataStatus.tags === 'success'
                ? theme['c-primary']
                : task.metadataStatus.tags === 'fail'
                  ? errorColor
                  : theme['c-font-label']
            }
            size={12}
          />
          <Text size={10} color={theme['c-font-label']}>
            标签
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Icon
            name={
              task.metadataStatus.cover === 'success'
                ? 'checkbox-marked'
                : task.metadataStatus.cover === 'fail'
                  ? 'close'
                  : 'checkbox-blank-outline'
            }
            color={
              task.metadataStatus.cover === 'success'
                ? theme['c-primary']
                : task.metadataStatus.cover === 'fail'
                  ? errorColor
                  : theme['c-font-label']
            }
            size={12}
          />
          <Text size={10} color={theme['c-font-label']}>
            封面
          </Text>
        </View>
        <View style={styles.metaItem}>
          <Icon
            name={
              task.metadataStatus.lyric === 'success'
                ? 'checkbox-marked'
                : task.metadataStatus.lyric === 'fail'
                  ? 'close'
                  : 'checkbox-blank-outline'
            }
            color={
              task.metadataStatus.lyric === 'success'
                ? theme['c-primary']
                : task.metadataStatus.lyric === 'fail'
                  ? errorColor
                  : theme['c-font-label']
            }
            size={12}
          />
          <Text size={10} color={theme['c-font-label']}>
            歌词
          </Text>
        </View>
        {hasMetaError && task.status === 'completed' && (
          <TouchableOpacity style={styles.retryButton} onPress={handleRetry}>
            <Icon name="available_updates" size={14} color={theme['c-primary-font-active']} />
          </TouchableOpacity>
        )}
      </View>
    )

    return (
      <View style={styles.container}>
        <Image url={task.musicInfo.meta.picUrl} style={styles.artwork} />
        <View style={styles.info}>
          <Text numberOfLines={1}>
            {task.musicInfo.name}
            <Text size={12} color={theme['c-font-label']}>
              {' '}
              {task.musicInfo.singer}
            </Text>
          </Text>
          <View style={styles.detailsRow}>
            <Text size={11} color={theme['c-font-label']}>
              {task.quality.toUpperCase()}
            </Text>
            {task.status === 'completed' && task.progress.total > 0 && (
              <Text size={11} color={theme['c-font-label']}>
                {' '}
                • {sizeFormate(task.progress.total)}
              </Text>
            )}
            <Text size={11} color={theme['c-font-label']}>
              {' '}
              • {dateFormat(task.createdAt, 'Y-M-D h:m')}
            </Text>
          </View>
          {renderStatus()}
          {task.status === 'completed' && renderMetadataStatus()}
        </View>
        <View style={styles.actionsContainer}>
          {!task.isRemoteSynced && task.status === 'paused' && (
            <TouchableOpacity onPress={handleResume} style={styles.actionButton}>
              <Icon name="play-outline" size={18} color={theme['c-primary']} />
            </TouchableOpacity>
          )}
          {!task.isRemoteSynced &&
            (task.status === 'error' || (task.status === 'completed' && hasMetaError)) && (
              <TouchableOpacity onPress={handleRetry} style={styles.actionButton}>
                <Icon name="available_updates" size={18} color={theme['c-primary']} />
              </TouchableOpacity>
            )}
          <TouchableOpacity onPress={() => onRemove(task.id)} style={styles.actionButton}>
            <Icon name="close" size={16} color={theme['c-font-label']} />
          </TouchableOpacity>
        </View>
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flexDirection: 'row',
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
    alignItems: 'center',
  },
  artwork: {
    width: 60,
    height: 60,
    borderRadius: 6,
  },
  info: {
    flex: 1,
    marginLeft: 15,
    justifyContent: 'center',
    gap: 4,
  },
  progressDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  detailsRow: {
    flexDirection: 'row',
    marginTop: 4,
    marginBottom: 4,
  },
  actionButton: {
    padding: 10,
  },
  actionsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metadataContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  retryButton: {
    marginLeft: 'auto',
    padding: 4,
  },
})
