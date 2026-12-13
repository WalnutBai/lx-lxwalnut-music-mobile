import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'

export interface TrackDossierPanelType {
  show: (musicInfo: LX.Music.MusicInfo, index?: number) => void
}

interface DossierRow {
  label: string
  value: string
}

const QUALITY_LABEL: Record<string, string> = {
  '128k': '标准',
  '320k': '高品质',
  flac: '无损',
  flac24bit: 'Hi-Res',
  hires: 'Hi-Res',
  atmos: '全景声',
  master: '母带',
}

const qualityLabels = (musicInfo: LX.Music.MusicInfo): string => {
  const qualitys = (musicInfo.meta as { qualitys?: string[] } | undefined)?.qualitys
  if (!Array.isArray(qualitys) || qualitys.length === 0) return '-'
  return qualitys.map((key) => QUALITY_LABEL[key] ?? key).join(' / ')
}

const buildRows = (musicInfo: LX.Music.MusicInfo, index: number): DossierRow[] => {
  const meta = (musicInfo.meta ?? {}) as unknown as Record<string, unknown>
  const rows: DossierRow[] = [
    { label: '曲名', value: musicInfo.name || '-' },
    { label: '歌手', value: musicInfo.singer || '-' },
    { label: '专辑', value: (meta.albumName as string) || '-' },
    { label: '平台', value: musicInfo.source || '-' },
    { label: '音质', value: qualityLabels(musicInfo) },
    { label: 'ID', value: String(musicInfo.id ?? meta.songId ?? '-') },
  ]
  if (index >= 0) rows.unshift({ label: '序号', value: `#${index + 1}` })
  if (meta.albumId) rows.push({ label: '专辑 ID', value: String(meta.albumId) })
  if (meta.hash) rows.push({ label: 'Hash', value: String(meta.hash) })
  return rows
}

export default forwardRef<TrackDossierPanelType>((_props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  const modalRef = useRef<ModalType>(null)
  const [rows, setRows] = useState<DossierRow[]>([])
  const [title, setTitle] = useState('')

  useImperativeHandle(ref, () => ({
    show(musicInfo, index = -1) {
      setTitle(musicInfo.name || t('track_detail'))
      setRows(buildRows(musicInfo, index))
      modalRef.current?.setVisible(true)
    },
  }))

  return (
    <Modal ref={modalRef} bgColor="rgba(0,0,0,0.6)">
      <View style={[styles.panel, { backgroundColor: theme['c-main-background'] }]}>
        <Text size={15} color={theme['c-font']} style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.content}>
          {rows.map((row) => (
            <View key={row.label} style={[styles.row, { borderBottomColor: theme['c-border-background'] }]}>
              <Text size={12} color={theme['c-font-label']} style={styles.label}>
                {row.label}
              </Text>
              <Text size={12} color={theme['c-font']} style={styles.value} numberOfLines={3}>
                {row.value}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  panel: {
    marginHorizontal: 18,
    marginTop: 100,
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
    maxHeight: 460,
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
})
