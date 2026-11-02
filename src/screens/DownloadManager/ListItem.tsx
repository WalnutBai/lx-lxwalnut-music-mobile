import { memo, useMemo, useCallback, useRef, useState, useEffect } from 'react'
import { View, TouchableOpacity } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import Button, { type BtnType } from '@/components/common/Button'
import Menu, { type MenuType } from '@/components/common/Menu'
import { useSurface, useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { sizeFormate } from '@/utils/common'
import { resumeTask, retryTask, retryUploadTask } from '@/core/download'

const qualityBadgeLabel = (quality?: string): string => {
  if (!quality) return ''
  const value = quality.toLowerCase()
  if (value.includes('flac24') || value.includes('hires') || value.includes('atmos') || value.includes('master')) {
    return 'HR'
  }
  if (value.includes('flac')) return 'SQ'
  if (value.includes('320')) return 'HQ'
  if (value.includes('128')) return 'LQ'
  return ''
}

const MENU_ITEM_WIDTH = 116
const MENU_ITEM_HEIGHT = 44

export default memo(
  ({
    task: initialTask,
    onRemove,
  }: {
    task: LX.Download.DownloadTask
    onRemove: (id: string) => void
  }) => {
    const theme = useTheme()
    // 卡片面走 surface 体系（与全站卡片、下载页搜索行 / 页签同一个面）
    const surface = useSurface()
    const [task, setTask] = useState(initialTask)
    const errorColor = theme['c-600']
    const moreBtnRef = useRef<BtnType>(null)
    const menuRef = useRef<MenuType>(null)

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
      if (task.status === 'error' && task.target && task.target !== 'local' && task.localFilePath) {
        retryUploadTask(task.id)
      } else {
        retryTask(task.id)
      }
    }, [task.id, task.status, task.target, task.localFilePath])

    const handleResume = useCallback(() => {
      void resumeTask(task.id)
    }, [task.id])

    const qualityLabel = qualityBadgeLabel(task.quality)
    const formatLabel = useMemo(() => {
      const ext = task.fileName?.split('.').pop()
      return ext && ext !== task.fileName ? ext.toUpperCase() : ''
    }, [task.fileName])
    const interval = task.musicInfo.interval

    const moreMenus = useMemo(
      () => [
        { action: 'retry', label: '重新下载' },
        { action: 'remove', label: '删除记录' },
      ] as const,
      []
    )

    const showMore = useCallback(() => {
      moreBtnRef.current?.measure((x, y, width, height, pageX, pageY) => {
        menuRef.current?.show(
          { x: Math.ceil(pageX), y: Math.ceil(pageY), w: Math.ceil(width), h: Math.ceil(height) },
          { width: MENU_ITEM_WIDTH, height: MENU_ITEM_HEIGHT }
        )
      })
    }, [])

    const renderProgress = () => {
      if (task.isRemoteSynced) {
        return (
          <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
            由其他设备同步或导入的下载记录
          </Text>
        )
      }
      switch (task.status) {
        case 'downloading':
          return (
            <View>
              <View
                style={[styles.progressTrack, { backgroundColor: theme['c-primary-background-hover'] }]}
              >
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${Math.max(0, Math.min(1, task.progress.percent)) * 100}%`,
                      backgroundColor: theme['c-primary'],
                    },
                  ]}
                />
              </View>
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
        case 'waiting':
          return (
            <Text size={12} color={theme['c-font-label']}>
              等待中...
            </Text>
          )
        case 'paused':
          return (
            <Text size={12} color={theme['c-font-label']}>
              已中断，可继续下载
            </Text>
          )
        case 'error':
          return (
            <Text size={12} color={errorColor} numberOfLines={2}>
              {task.errorMsg || '下载失败'}
            </Text>
          )
        default:
          return null
      }
    }

    return (
      <View
        style={[
          styles.card,
          /*
            ⚠️ 2026-11-03 用户：「下载界面的卡片和全局卡片不是一个色调」。
            原来用的是 `c-primary-background`（**主色浅染**那一档），
            在暗色壁纸主题下是一块偏白的板，和全站卡片（`c-surface` / 玻璃面）差一档色温。
            统一到 `surface` 体系：有壁纸时是玻璃纱、纯色主题时是主题实色面。
          */
          {
            backgroundColor: surface.surface,
            borderColor: surface.border,
          },
        ]}
      >
        <View style={styles.row}>
          <Image url={task.musicInfo.meta.picUrl} style={styles.artwork} />
          <View style={styles.info}>
            <Text numberOfLines={1} size={14}>
              {task.musicInfo.name || task.fileName?.replace(/\.[^.]+$/, '') || ''}
            </Text>
            <View style={styles.subRow}>
              {qualityLabel
                ? (
                    <View
                      style={[
                        styles.qualityBadge,
                        { backgroundColor: theme['c-primary-background-hover'] },
                      ]}
                    >
                      <Text size={10} color={theme['c-primary']} numberOfLines={1}>
                        {qualityLabel}
                      </Text>
                    </View>
                  )
                : null}
              <Text
                size={12}
                color={theme['c-font-label']}
                numberOfLines={1}
                style={styles.singer}
              >
                {task.musicInfo.singer}
              </Text>
            </View>
            {renderProgress()}
            {hasMetaError && task.status === 'completed'
              ? (
                  <TouchableOpacity onPress={handleRetry} activeOpacity={0.7} hitSlop={6}>
                    <Text size={11} color={theme['c-primary']}>
                      标签/封面/歌词写入失败，点此重试
                    </Text>
                  </TouchableOpacity>
                )
              : null}
          </View>

          <View style={styles.right}>
            {interval
              ? (
                  <Text size={12} color={theme['c-font-label']}>
                    {interval}
                  </Text>
                )
              : null}
            {task.status === 'completed' && formatLabel
              ? (
                  <View
                    style={[
                      styles.formatBadge,
                      { backgroundColor: theme['c-primary-background-hover'] },
                    ]}
                  >
                    <Text size={10} color={theme['c-font']}>
                      {formatLabel}
                    </Text>
                  </View>
                )
              : null}
            {task.status === 'completed' && task.progress.total > 0
              ? (
                  <Text size={12} color={theme['c-font-label']}>
                    {sizeFormate(task.progress.total)}
                  </Text>
                )
              : null}
            {task.status === 'downloading'
              ? (
                  <Text size={12} color={theme['c-primary']}>
                    {Math.round(task.progress.percent * 100)}%
                  </Text>
                )
              : null}
            {!task.isRemoteSynced && task.status === 'paused'
              ? (
                  <TouchableOpacity onPress={handleResume} style={styles.iconBtn} activeOpacity={0.7}>
                    <Icon name="play-outline" size={18} color={theme['c-primary']} />
                  </TouchableOpacity>
                )
              : null}
            {!task.isRemoteSynced && task.status === 'error'
              ? (
                  <TouchableOpacity onPress={handleRetry} style={styles.iconBtn} activeOpacity={0.7}>
                    <Icon name="available_updates" size={18} color={theme['c-primary']} />
                  </TouchableOpacity>
                )
              : null}
            <Button ref={moreBtnRef} style={styles.iconBtn} onPress={showMore}>
              <Icon name="dots-vertical" size={16} color={theme['c-font-label']} />
            </Button>
          </View>
        </View>
        <Menu
          ref={menuRef}
          menus={moreMenus}
          width={MENU_ITEM_WIDTH}
          height={MENU_ITEM_HEIGHT}
          fontSize={14}
          onPress={({ action }) => {
            if (action === 'retry') handleRetry()
            else onRemove(task.id)
          }}
        />
      </View>
    )
  }
)

const styles = createStyle({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  artwork: {
    width: 48,
    height: 48,
    borderRadius: 8,
  },
  info: {
    flex: 1,
    minWidth: 0,
    marginLeft: 10,
    justifyContent: 'center',
    gap: 4,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  singer: {
    flexShrink: 1,
  },
  qualityBadge: {
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  formatBadge: {
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginLeft: 8,
    flexShrink: 0,
  },
  iconBtn: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  progressDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 2,
  },
})
