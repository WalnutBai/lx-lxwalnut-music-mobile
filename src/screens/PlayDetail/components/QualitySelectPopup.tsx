import { forwardRef, useImperativeHandle, useRef, useState, useCallback } from 'react'
import { Text, TouchableOpacity, StyleSheet } from 'react-native'
import Modal, { type ModalType } from '@/components/common/Modal'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import { QUALITY_RANK } from '@/core/music/utils'
import playerState from '@/store/player/state'
import playerAction from '@/store/player/action'
import { setStatusText } from '@/core/player/playStatus'
import { fetchActualQualities } from '@/utils/musicSdk/qs/musicDetail.js'

export interface QualitySelectPopupType {
  show: () => void
}

interface QualityItem {
  quality: LX.Quality
  label: string
  name: string
  size: string
}

const QUALITY_LABELS: Record<LX.Quality, { prefix: string; name: string }> = {
  master: { prefix: '臻品母带 ', name: 'Master' },
  atmos_plus: { prefix: '臻品全景声 ', name: 'Atmos+' },
  atmos: { prefix: '臻品全景声 ', name: 'Atmos' },
  hires: { prefix: '臻品音质 ', name: 'Hi-Res' },
  flac: { prefix: '无损音质 ', name: 'FLAC' },
  '320k': { prefix: '高品音质 ', name: '320K' },
  '192k': { prefix: '高品音质 ', name: '192K' },
  '128k': { prefix: '普通音质 ', name: '128K' },
}

const QUALITY_COLORS: Record<LX.Quality, string> = {
  master: '#d32f2f',
  atmos_plus: '#9c27b0',
  atmos: '#ff9800',
  hires: '#e91e63',
  flac: '#ffc107',
  '320k': '#007aff',
  '192k': '#888888',
  '128k': '#888888',
}

const formatSize = (size: number | string | null | undefined): string => {
  if (!size) return ''
  if (typeof size === 'string') return ` (${size})`
  if (size >= 1024 * 1024 * 1024) {
    return ` (${(size / (1024 * 1024 * 1024)).toFixed(1)}GB)`
  }
  if (size >= 1024 * 1024) {
    return ` (${(size / (1024 * 1024)).toFixed(0)}MB)`
  }
  if (size >= 1024) {
    return ` (${(size / 1024).toFixed(0)}KB)`
  }
  return ''
}

export default forwardRef<QualitySelectPopupType, { compact?: boolean }>(
  ({ compact = false }, ref) => {
    const [visible, setVisible] = useState(false)
    const [selectedQuality, setSelectedQuality] = useState<LX.Quality>(playerState.playQuality)
    // 汽水的档位以网关实际拥有的为准（歌曲没有的档位不显示），异步查到后覆盖渲染
    const [qsQualities, setQsQualities] = useState<Record<string, { size?: string }> | null>(null)
    const modalRef = useRef<ModalType>(null)

    useImperativeHandle(ref, () => ({
      show() {
        setSelectedQuality(playerState.playQuality)
        const info = playerState.playMusicInfo.musicInfo
        if (info?.source === 'qs') {
          setQsQualities(null)
          void fetchActualQualities(info as LX.Music.MusicInfoOnline).then((actual) => {
            if (actual) setQsQualities(actual)
          })
        } else {
          setQsQualities(null)
        }
        modalRef.current?.setVisible(true)
      },
    }))

    const handleSelect = useCallback(async (quality: LX.Quality) => {
      const musicInfo = playerState.playMusicInfo.musicInfo
      if (!musicInfo) return

      console.log(`USER_SELECT_QUALITY event=begin`)
      console.log(
        `USER_SELECT_QUALITY event=context song=${musicInfo.name} singer=${musicInfo.singer}`
      )
      console.log(`USER_SELECT_QUALITY event=context source=${musicInfo.source}`)
      console.log(
        `[PLAYER][quality_user] available_qualities: ${Object.keys(musicInfo.meta._qualitys ?? {}).join(', ')}`
      )
      console.log(`USER_SELECT_QUALITY event=context_end`)

      modalRef.current?.setVisible(false)
      setSelectedQuality(quality)
      playerAction.setPlayQuality(quality)

      setStatusText(`尝试切换 ${quality.toUpperCase()}`)

      const { setMusicUrl } = await import('@/core/player/player')
      setMusicUrl(musicInfo, true)

      console.log(`USER_SELECT_QUALITY event=end`)
    }, [])

    const musicInfo = playerState.playMusicInfo.musicInfo
    const isQs = musicInfo?.source === 'qs'
    // 汽水：优先用网关查到的实际档位（歌曲没有的档位不展示）；
    // 查询中/失败时回退到 meta._qualitys，保证弹窗始终可用。
    const qualitySource: Record<string, { size?: number | string | null }> | undefined =
      isQs && qsQualities
        ? qsQualities
        : (musicInfo?.meta?._qualitys as Record<string, { size?: number | string | null }>) ??
          undefined
    const availableQualities: QualityItem[] = qualitySource
      ? [...QUALITY_RANK]
          .reverse()
          .filter((q) => qualitySource[q])
          .map((q) => {
            const qInfo = qualitySource[q]
            const labelInfo = QUALITY_LABELS[q] || { prefix: '', name: q.toUpperCase() }
            return {
              quality: q,
              label: labelInfo.prefix,
              name: labelInfo.name,
              size: formatSize(qInfo?.size),
            }
          })
      : []

    const handleClose = useCallback(() => {
      modalRef.current?.setVisible(false)
    }, [])

    return (
      <Modal ref={modalRef} bgHide={false} statusBarPadding={false}>
        <TouchableOpacity style={styles.overlay} activeOpacity={1} onPress={handleClose}>
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => {}}
            style={[styles.container, compact && styles.containerCompact]}
          >
            {availableQualities.map((item, index) => (
              <TouchableOpacity
                key={item.quality}
                style={[
                  styles.qualityItem,
                  selectedQuality === item.quality && styles.qualityItemSelected,
                ]}
                onPress={() => handleSelect(item.quality)}
              >
                <Text>
                  <Text style={styles.qualityLabel}>{item.label}</Text>
                  <Text
                    style={[
                      styles.qualityName,
                      { color: QUALITY_COLORS[item.quality] || '#ffffff' },
                    ]}
                  >
                    {item.name}
                  </Text>
                  <Text style={styles.qualityLabel}>{item.size}</Text>
                </Text>
              </TouchableOpacity>
            ))}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    )
  }
)

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  container: {
    width: '80%',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
    borderRadius: scaleSizeW(12),
    padding: scaleSizeW(8),
  },
  containerCompact: {
    width: '52%',
  },
  qualityItem: {
    paddingVertical: scaleSizeH(14),
    paddingHorizontal: scaleSizeW(20),
    opacity: 1,
  },
  qualityItemSelected: {
    opacity: 0.4,
  },
  qualityLabel: {
    color: '#000000',
    fontSize: scaleSizeW(16),
    lineHeight: scaleSizeW(22),
  },
  qualityName: {
    fontSize: scaleSizeW(16),
    lineHeight: scaleSizeW(22),
    fontWeight: 'bold',
  },
  qualityLabelSelected: {
    color: '#666666',
  },
})
