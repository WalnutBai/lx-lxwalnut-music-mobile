import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { Clipboard, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSurface, useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { sources } from '@/utils/sourceTest/constants'
import { clearSourceTestHistory, loadSourceTestHistory } from '@/utils/sourceTest/history'
import type { SourceTestHistoryRecord } from '@/utils/sourceTest/history'
import LogConfirmAlert, { type LogConfirmAlertType } from '@/components/common/LogConfirmAlert'
import { styles } from './styles'
import ResultView from './ResultView'

export interface HistoryModalHandle {
  setVisible: (visible: boolean) => void
}

const sourceName = (id: string): string => sources.find((source) => source.id === id)?.name ?? id

const formatTime = (time: number): string => new Date(time).toLocaleString()

const HistoryModal = forwardRef<HistoryModalHandle>((_props, ref) => {
  const t = useI18n()
  const theme = useTheme()
  // 胶囊按钮面（与「新建歌单」同款）
  const surface = useSurface()
  const modalRef = useRef<LogConfirmAlertType>(null)
  const [records, setRecords] = useState<SourceTestHistoryRecord[]>([])
  const [selected, setSelected] = useState<SourceTestHistoryRecord | null>(null)

  const refresh = async () => {
    setRecords(await loadSourceTestHistory())
  }

  const copyDetail = async () => {
    if (!selected) return
    const lines: string[] = [
      `${selected.title}  ${formatTime(selected.time)}`,
      selected.results
        .map((result) =>
          [
            `${result.name}: ${result.status === 'success' ? '[OK]' : '[FAIL]'} ${result.message}`,
            result.searchedSong ? `  找到: ${result.searchedSong}` : '',
            ...(result.fullResults
              ? Object.entries(result.fullResults).map(
                  ([quality, entry]) => `  ${quality} --> ${entry.actual}`
                )
              : []),
          ]
            .filter(Boolean)
            .join('\n')
        )
        .join('\n'),
      selected.log ? `\n【${t('setting_basic_source_test_history_log')}】\n${selected.log}` : '',
    ]
    try {
      await Clipboard.setString(lines.join('\n'))
      toast(t('setting_basic_source_test_copy_success'))
    } catch {
      toast(t('setting_basic_source_test_copy_failed'))
    }
  }

  /** 只复制「本次日志」正文（不含结果摘要），对应上面那颗按钮 */
  const copyLog = async () => {
    if (!selected?.log) return
    try {
      await Clipboard.setString(selected.log)
      toast(t('setting_basic_source_test_copy_success'))
    } catch {
      toast(t('setting_basic_source_test_copy_failed'))
    }
  }

  const handleClear = () => {
    void clearSourceTestHistory().then(() => {
      setSelected(null)
      void refresh()
      toast(t('setting_basic_source_test_history_cleared'))
    })
  }

  useImperativeHandle(ref, () => ({
    setVisible: (visible: boolean) => {
      if (visible) {
        setSelected(null)
        void refresh()
      }
      modalRef.current?.setVisible(visible)
    },
  }))

  const renderList = () => (
    <View style={styles.logContent} onStartShouldSetResponder={() => true}>
      {records.length === 0 ? (
        <Text size={13}>{t('setting_basic_source_test_history_empty')}</Text>
      ) : (
        records.map((record) => (
          <TouchableOpacity
            key={record.id}
            style={[styles.historyItem, { borderBottomColor: theme['c-border-background'] }]}
            onPress={() => setSelected(record)}
            activeOpacity={0.7}
          >
            <Text style={[styles.historyTime, { color: theme['c-font'] }]}>
              {formatTime(record.time)}　·　{record.title}
              {record.searchMode === 'id'
                ? `　·　${t('setting_basic_source_test_search_by_id')}`
                : `　·　${t('setting_basic_source_test_search_by_name')}`}
            </Text>
            <Text style={[styles.historyMeta, { color: theme['c-font-label'] }]}>
              {record.coverage.map(sourceName).join('、')}
            </Text>
            <Text style={[styles.historyMeta, { color: theme['c-font-label'] }]}>
              {t('setting_basic_source_test_history_stats', {
                pass: record.stats.pass,
                downgrade: record.stats.downgrade,
                warn: record.stats.warn,
                error: record.stats.error,
              })}
            </Text>
          </TouchableOpacity>
        ))
      )}
    </View>
  )

  const renderDetail = () => {
    if (!selected) return null
    return (
      <View style={styles.logContent} onStartShouldSetResponder={() => true}>
        <TouchableOpacity
          style={styles.historyBackBtn}
          onPress={() => setSelected(null)}
          activeOpacity={0.7}
        >
          <Text size={13} style={{ color: theme['c-font'] }}>
            {t('setting_basic_source_test_history_back')}
          </Text>
        </TouchableOpacity>
        <ResultView results={selected.results} />
        {/*
          ⚠️ 2026-11-03 用户：「本次日志被截断，手指划不动，还得用鼠标」。
          根因：日志是一个**嵌套 ScrollView**（外层 Modal 也是滚动容器），
          内层拿不到手势 → 只能拖滚动条。
          按要求**删掉这块日志文本**，只留一颗「复制日志」按钮，
          需要看全文就复制出去看，不再在这个小窗里滚。
        */}
        {selected.log ? (
          <View style={styles.historyLogActions}>
            <TouchableOpacity
              activeOpacity={0.7}
              accessibilityRole="button"
              onPress={() => void copyLog()}
              style={[
                styles.logPill,
                {
                  backgroundColor: surface.surface,
                  borderColor: surface.border,
                },
              ]}
            >
              <Text size={12} color={theme['c-primary']}>
                {t('setting_basic_source_test_copy_log')}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {/* 底部留白：最后一张结果卡不会被底部的「复制全部 / 关闭」按钮压住 */}
        <View style={{ height: 16 }} />
      </View>
    )
  }

  return (
    <LogConfirmAlert
      ref={modalRef}
      cancelText={t('setting_basic_source_test_close')}
      confirmText={t('setting_basic_source_test_clear_records')}
      onConfirm={handleClear}
      showConfirm={!selected && records.length > 0}
      reverseBtn={true}
      middleText={t('setting_basic_source_test_copy_all')}
      onMiddle={copyDetail}
      showMiddle={!!selected}
    >
      {selected ? renderDetail() : renderList()}
    </LogConfirmAlert>
  )
})

HistoryModal.displayName = 'HistoryModal'

export default HistoryModal
