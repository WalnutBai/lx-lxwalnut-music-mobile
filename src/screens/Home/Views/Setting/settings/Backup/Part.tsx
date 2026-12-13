import { memo, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { toast } from '@/utils/tools'
import { getData, saveData } from '@/plugins/storage'
import SubLabel from './SubLabel'
import { useAk } from '../../prts/useAk'
import AkRow from '../../prts/AkRow'
import AkButton from '../../prts/AkButton'
import CheckGrid, { type CheckGridItem } from './CheckGrid'
import ListImportExport, { type ListImportExportType } from './ListImportExport'
import BackupHistoryPanel, { type BackupHistoryPanelType } from './BackupHistoryPanel'
import {
  formatBackupTime,
  getBackupHistory,
  subscribeBackupHistory,
  type BackupRecord,
} from './history'
import { sizeFormate } from '@/utils'

const SELECTION_STORAGE_KEY = 'backup_part_selection'

const INITIAL_SELECTION: LX.ConfigFile.BackupSelection = {
  lists: true,
  playStats: true,
  downloadTasks: true,
  settings: true,
  themes: true,
  images: true,
  cookies: false,
  webAccounts: true,
}

const OPTIONS: Array<{
  key: keyof LX.ConfigFile.BackupSelection
  label: keyof Message
  labelEn: string
}> = [
  { key: 'lists', label: 'setting_backup_option_lists', labelEn: 'lists' },
  { key: 'playStats', label: 'setting_backup_option_play_stats', labelEn: 'stats' },
  { key: 'downloadTasks', label: 'setting_backup_option_download_tasks', labelEn: 'tasks' },
  { key: 'settings', label: 'setting_backup_option_settings', labelEn: 'config' },
  { key: 'themes', label: 'setting_backup_option_themes', labelEn: 'theme' },
  { key: 'images', label: 'setting_backup_option_images', labelEn: 'images' },
  { key: 'cookies', label: 'setting_backup_option_cookies', labelEn: 'cookie' },
]

let cachedSelection: LX.ConfigFile.BackupSelection | null = null
const selectionReady = getData<LX.ConfigFile.BackupSelection>(SELECTION_STORAGE_KEY)
  .then((saved) => (cachedSelection = { ...INITIAL_SELECTION, ...(saved ?? {}) }))
  .catch(() => (cachedSelection = { ...INITIAL_SELECTION }))

export default memo(() => {
  const t = useI18n()
  const { ak, s } = useAk()
  const listImportExportRef = useRef<ListImportExportType>(null)
  const historyPanelRef = useRef<BackupHistoryPanelType>(null)
  const [history, setHistory] = useState<BackupRecord[]>([])
  const [selection, setSelection] = useState(cachedSelection)

  useEffect(() => {
    void getBackupHistory().then(setHistory)
    return subscribeBackupHistory(setHistory)
  }, [])

  useEffect(() => {
    if (selection) return
    let canceled = false
    void selectionReady.then(() => {
      if (!canceled) setSelection(cachedSelection)
    })
    return () => {
      canceled = true
    }
  }, [selection])

  if (!selection) return null

  const toggle = (key: keyof LX.ConfigFile.BackupSelection, check: boolean) => {
    const next = { ...selection, [key]: check }
    cachedSelection = next
    setSelection(next)
    void saveData(SELECTION_STORAGE_KEY, next)
  }
  const run = (action: 'import' | 'export') => {
    if (!Object.values(selection).some(Boolean)) {
      toast(t('setting_backup_select_required'))
      return
    }
    listImportExportRef.current?.[action](selection)
  }

  const selectedCount = OPTIONS.filter((option) => selection[option.key]).length
  const lastRecord = history[0]

  const items: CheckGridItem[] = OPTIONS.map((option) => ({
    key: option.key,
    label: t(option.label),
    labelEn: option.labelEn,
    value: selection[option.key],
    onChange: (check) => toggle(option.key, check),
  }))

  return (
    <>
      <SubLabel
        title={t('setting_backup_all')}
        titleEn="content"
        count={`${selectedCount} / 7 项`}
      />
      <CheckGrid items={items} />
      <AkRow
        label={t('setting_backup_part_export_list')}
        labelEn="export"
        active
        onPress={() => { run('export') }}
        right={
          <AkButton size="sm" onPress={() => { run('export') }}>
            {t('setting_backup_all_export')}
          </AkButton>
        }
      />
      <AkRow
        label={t('setting_backup_part_import_list')}
        labelEn="import"
        onPress={() => { run('import') }}
        right={
          <AkButton size="sm" onPress={() => { run('import') }}>
            {t('setting_backup_all_import')}
          </AkButton>
        }
      />
      <AkRow
        label="上次备份"
        labelEn="last backup"
        right={
          <Text size={11} color={ak.fgMuted} style={{ fontFamily: 'monospace' }}>
            {lastRecord ? `${formatBackupTime(lastRecord.time)} · ${sizeFormate(lastRecord.size)}` : '-- · --'}
          </Text>
        }
      />
      <AkRow
        label="备份历史"
        labelEn="history"
        last
        onPress={() => { historyPanelRef.current?.show() }}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text size={11} color={ak.fgMuted} style={{ fontFamily: 'monospace' }}>
              {history.length}
            </Text>
            <Text size={16} color={ak.fgSubtle} style={{ marginLeft: s(6) }}>
              ›
            </Text>
          </View>
        }
      />
      <ListImportExport ref={listImportExportRef} />
      <BackupHistoryPanel ref={historyPanelRef} onChange={setHistory} />
    </>
  )
})
