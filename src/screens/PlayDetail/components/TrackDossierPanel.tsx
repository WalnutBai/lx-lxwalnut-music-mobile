import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { getMusicUrl } from '@/core/music'
import { getResolvedMusicUrl } from '@/core/player/player'
import { useI18n } from '@/lang'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import { useTheme } from '@/store/theme/hook'
import { toOldMusicInfo } from '@/utils'
import musicSdk from '@/utils/musicSdk'
import { clipboardWriteText, createStyle, openUrl, toast } from '@/utils/tools'

export interface TrackDossierPanelType {
  show: (musicInfo: LX.Music.MusicInfo, index?: number) => void
}

interface DossierRow {
  label: string
  value: string
  action?: 'detailPage' | 'link'
}

const buildRows = (musicInfo: LX.Music.MusicInfo, index: number): DossierRow[] => {
  const meta = (musicInfo.meta ?? {}) as unknown as Record<string, unknown>
  const rows: DossierRow[] = [
    { label: '曲名', value: musicInfo.name || '-' },
    { label: '歌手', value: musicInfo.singer || '-' },
    { label: '平台', value: musicInfo.source || '-' },
    { label: 'ID', value: String(musicInfo.id ?? meta.songId ?? '-') },
    { label: '播放链接', value: '', action: 'link' },
  ]
  if (index >= 0) rows.unshift({ label: '序号', value: `#${index + 1}` })
  if (meta.hash) rows.push({ label: 'Hash', value: String(meta.hash) })
  rows.push({ label: '歌曲详情页', value: '打开', action: 'detailPage' })
  return rows
}

const resolvePlayUrl = async (musicInfo: LX.Music.MusicInfo): Promise<string> => {
  const current = playerState.playMusicInfo.musicInfo
  const resolved = getResolvedMusicUrl()
  if (
    current &&
    current.id === musicInfo.id &&
    current.source === musicInfo.source &&
    resolved.url &&
    (resolved.id === musicInfo.id || resolved.id === current.id)
  ) {
    return resolved.url
  }

  const fetchQuality = async (quality: LX.Quality): Promise<string> => {
    try {
      const url = await getMusicUrl({
        musicInfo,
        quality,
        isRefresh: false,
        allowToggleSource: false,
        silent: true,
      })
      return url || ''
    } catch {
      return ''
    }
  }

  const preferred = settingState.setting['player.playQuality']
  let url = await fetchQuality(preferred)
  if (!url && preferred !== '128k') url = await fetchQuality('128k')
  return url
}

export default forwardRef<TrackDossierPanelType>((_props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const modalRef = useRef<ModalType>(null)
  const linkRequestRef = useRef(0)
  const [rows, setRows] = useState<DossierRow[]>([])
  const [title, setTitle] = useState('')
  const [musicInfo, setMusicInfo] = useState<LX.Music.MusicInfo | null>(null)
  const [linkUrl, setLinkUrl] = useState('')
  const [linkLoading, setLinkLoading] = useState(false)

  useImperativeHandle(ref, () => ({
    show(info, index = -1) {
      setTitle(info.name || t('track_detail'))
      setMusicInfo(info)
      setRows(buildRows(info, index))
      setLinkUrl('')
      setLinkLoading(true)
      const requestId = ++linkRequestRef.current
      void resolvePlayUrl(info).then((url) => {
        if (linkRequestRef.current !== requestId) return
        setLinkUrl(url)
        setLinkLoading(false)
      })
      modalRef.current?.setVisible(true)
    },
  }))

  const copyRow = (row: DossierRow, value: string) => {
    if (row.action === 'link' && !linkUrl) {
      toast(linkLoading ? '正在获取播放链接' : '暂无播放链接')
      return
    }
    clipboardWriteText(value)
    toast(t('copied_to_clipboard'))
  }

  const openDetailPage = () => {
    if (!musicInfo) return
    const url = musicSdk[musicInfo.source as LX.OnlineSource]?.getMusicDetailPageUrl(
      toOldMusicInfo(musicInfo)
    )
    if (!url) {
      toast('该歌曲没有歌曲详情页')
      return
    }
    void openUrl(url)
  }

  const panelBaseColor =
    theme['c-page-base'] || theme['c-content-background'] || (theme.isDark ? '#1b1b1b' : '#ffffff')
  const panelSurfaceColor = theme['c-music-bar'] || theme['c-popup-background'] || panelBaseColor

  return (
    <Modal ref={modalRef} bgColor="rgba(0,0,0,0.6)">
      <View style={styles.container} pointerEvents="box-none">
        <View
          style={[
            styles.panel,
            {
              backgroundColor: panelBaseColor,
              borderColor: theme['c-surface-border'] || 'rgba(127,127,127,0.35)',
            },
          ]}
        >
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: panelSurfaceColor }]}
          />
          <Text size={15} color={theme['c-font']} style={styles.title} numberOfLines={2}>
            {title}
          </Text>
          <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
            {rows.map((row) => {
              if (row.action === 'detailPage') {
                return (
                  <View
                    key={row.label}
                    style={[styles.row, { borderBottomColor: theme['c-border-background'] }]}
                  >
                    <Text size={12} color={theme['c-font-label']} style={styles.label}>
                      {row.label}
                    </Text>
                    <View style={styles.value}>
                      <Pressable
                        onPress={openDetailPage}
                        accessibilityRole="button"
                        accessibilityLabel="打开歌曲详情页"
                        hitSlop={8}
                      >
                        <Text size={12} color={theme['c-primary']} style={styles.openText}>
                          打开
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )
              }
              const value =
                row.action === 'link' ? (linkLoading ? '获取中…' : linkUrl || '-') : row.value
              return (
                <Pressable
                  key={row.label}
                  onPress={() => copyRow(row, value)}
                  accessibilityRole="button"
                  accessibilityLabel={`${row.label} ${value}`}
                  style={[styles.row, { borderBottomColor: theme['c-border-background'] }]}
                >
                  <Text size={12} color={theme['c-font-label']} style={styles.label}>
                    {row.label}
                  </Text>
                  <Text size={12} color={theme['c-font']} style={styles.value} numberOfLines={3}>
                    {value}
                  </Text>
                </Pressable>
              )
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  panel: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(127,127,127,0.35)',
    maxHeight: '72%',
  },
  title: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 10,
    fontWeight: '700',
  },
  scroll: {
    flexShrink: 1,
  },
  content: {
    paddingHorizontal: 16,
    paddingBottom: 18,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: {
    width: 72,
  },
  value: {
    flex: 1,
  },
  openText: {
    fontWeight: '700',
  },
})
