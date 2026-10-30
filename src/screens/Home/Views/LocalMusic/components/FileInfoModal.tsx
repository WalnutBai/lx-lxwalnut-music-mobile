// 文件信息弹窗（歌曲行「三点」菜单 → 文件信息）：
// 展示 歌曲大小/时长/歌手/歌名/专辑/修改时间/文件位置，底部「加入排除列表」按钮
// 修改时间：优先用扫描存储的 ctime；旧数据无 ctime 时打开弹窗实时 stat 补读文件修改时间
// 文件位置行可点击复制（Clipboard）
// 加入排除列表 = 把该歌曲所在文件夹写入排除列表(blockFolders)并热更新移除该文件夹全部歌曲
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { TouchableOpacity, View, StyleSheet } from 'react-native'
import Text from '@/components/common/Text'
import Button from '@/components/common/Button'
import Modal, { type ModalType } from '@/components/common/Modal'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { confirmDialog, toast } from '@/utils/tools'
import { stat } from '@/utils/fs'
import Clipboard from '@react-native-clipboard/clipboard'
import { formatDuration, formatFileSize, formatDateTime } from '../utils'
import { formatSampleRate, formatBitDepth, formatChannels } from '@/utils/localAudioQuality'
import { blockFolder } from '../store'
import type { LocalSong } from '../types'

export interface FileInfoModalType {
  show: (song: LocalSong) => void
  hide: () => void
}

export default forwardRef<FileInfoModalType>((_props, ref) => {
  const theme = useTheme()
  const t = useI18n()
  const modalRef = useRef<ModalType>(null)
  const [song, setSong] = useState<LocalSong | null>(null)
  // 修改时间（毫秒）：旧缓存无 ctime 时实时读取文件系统
  const [mtime, setMtime] = useState(0)

  useImperativeHandle(ref, () => ({
    show(s: LocalSong) {
      // 先弹出弹窗（不阻塞），size / 修改时间后台补读
      setSong(s)
      setMtime(s.ctime || 0)
      modalRef.current?.setVisible(true)
      if (s.path) {
        void stat(s.path)
          .then((st) => {
            if (!st) return
            const mtime = st.lastModified ?? s.ctime ?? 0
            const size = st.size ?? s.size ?? 0
            setMtime(mtime)
            setSong({ ...s, size, ctime: mtime })
          })
          .catch(() => {})
      }
    },
    hide() {
      modalRef.current?.setVisible(false)
    },
  }))

  // 文件位置：点击复制到剪贴板
  const handleCopyPath = () => {
    if (!song) return
    void Clipboard.setString(song.path)
    toast(t('local_music_file_path_copied'))
  }

  const handleBlock = () => {
    if (!song) return
    void confirmDialog({
      message: t('local_music_block_confirm', { folder: song.folder }),
      confirmButtonText: t('local_music_block_confirm_btn'),
      cancelButtonText: t('cancel'),
    }).then(async (ok) => {
      if (!ok) return
      const removed = await blockFolder(song.folder)
      modalRef.current?.setVisible(false)
      if (removed > 0) {
        toast(t('local_music_block_success', { count: removed }), 'long')
      } else {
        toast(t('local_music_block_success_empty'))
      }
    })
  }

  const rows: Array<{ label: string; value: string }> = song
    ? [
        { label: t('local_music_file_name'), value: song.name || t('local_music_unknown_album') },
        {
          label: t('local_music_file_singer'),
          value: song.singer || t('local_music_unknown_artist'),
        },
        { label: t('local_music_file_album'), value: song.album || t('local_music_unknown_album') },
        // 真实音质：检测到（有 quality）才显示音质行与音频参数行
        ...(song.quality
          ? [
              {
                label: t('local_music_file_quality'),
                value: song.quality ? t(song.quality) : t('local_music_quality_unknown'),
              } as const,
              {
                label: t('local_music_file_audio_detail'),
                value:
                  [
                    formatSampleRate(song.sampleRate ?? 0),
                    formatBitDepth(song.bitDepth ?? 0),
                    formatChannels(song.channels ?? 0),
                  ]
                    .filter(Boolean)
                    .join(' / ') || t('local_music_quality_unknown'),
              } as const,
            ]
          : []),
        { label: t('local_music_file_duration'), value: formatDuration(song.duration) },
        { label: t('local_music_file_size'), value: formatFileSize(song.size) },
        { label: t('local_music_file_mtime'), value: formatDateTime(mtime) },
        { label: t('local_music_file_path'), value: song.path },
      ]
    : []

  return (
    <Modal ref={modalRef} animationType="fade" transparent bgColor="rgba(0,0,0,0.5)">
      <View style={styles.wrap}>
        <View style={{ ...styles.card, backgroundColor: theme['c-content-background'] }}>
          <Text size={15} color={theme['c-font']} style={styles.title}>
            {t('local_music_file_info_title')}
          </Text>
          {rows.map((row, index) => (
            <View key={row.label} style={styles.row}>
              <Text size={13} color={theme['c-font-label']} style={styles.rowLabel}>
                {row.label}
              </Text>
              {/* 文件位置行：点击复制 */}
              {index === rows.length - 1 ? (
                <TouchableOpacity
                  style={styles.rowValue}
                  onPress={handleCopyPath}
                  activeOpacity={0.5}
                >
                  <Text size={13} color={theme['c-primary']} numberOfLines={2}>
                    {row.value}
                  </Text>
                </TouchableOpacity>
              ) : (
                <Text size={13} color={theme['c-font']} style={styles.rowValue}>
                  {row.value}
                </Text>
              )}
            </View>
          ))}
          <View style={styles.btns}>
            <Button style={styles.btn} onPress={() => modalRef.current?.setVisible(false)}>
              <Text color={theme['c-font']}>{t('cancel')}</Text>
            </Button>
            <Button style={{ ...styles.btn, backgroundColor: '#e5484d' }} onPress={handleBlock}>
              <Text color="#ffffff" size={13}>
                {t('local_music_block_btn')}
              </Text>
            </Button>
          </View>
        </View>
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  card: {
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  title: {
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  row: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  rowLabel: {
    width: 70,
  },
  rowValue: {
    flex: 1,
  },
  btns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
    gap: 10,
  },
  btn: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
})
