import { memo, useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'

import SubTitle from '../../components/SubTitle'
import Button from '../../components/Button'
import Text from '@/components/common/Text'
import CheckBoxItem from '../../components/CheckBoxItem'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { getData, saveData } from '@/plugins/storage'
import ListImportExport, { type ListImportExportType } from './ListImportExport'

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
}> = [
  { key: 'lists', label: 'setting_backup_option_lists' },
  { key: 'playStats', label: 'setting_backup_option_play_stats' },
  { key: 'downloadTasks', label: 'setting_backup_option_download_tasks' },
  { key: 'settings', label: 'setting_backup_option_settings' },
  { key: 'themes', label: 'setting_backup_option_themes' },
  { key: 'images', label: 'setting_backup_option_images' },
  { key: 'cookies', label: 'setting_backup_option_cookies' },
  { key: 'webAccounts', label: 'setting_backup_option_web_accounts' },
]

let cachedSelection: LX.ConfigFile.BackupSelection | null = null
const selectionReady = getData<LX.ConfigFile.BackupSelection>(SELECTION_STORAGE_KEY)
  .then((saved) => (cachedSelection = { ...INITIAL_SELECTION, ...(saved ?? {}) }))
  .catch(() => (cachedSelection = { ...INITIAL_SELECTION }))

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const listImportExportRef = useRef<ListImportExportType>(null)
  const [selection, setSelection] = useState(cachedSelection)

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

  return (
    <>
      <SubTitle title={t('setting_backup_part')}>
        <View style={styles.options}>
          {OPTIONS.map((option, index) => (
            <View key={option.key} style={[styles.option, index % 2 === 1 && styles.optionSecond]}>
              <CheckBoxItem
                check={selection[option.key]}
                onChange={(check) => toggle(option.key, check)}
              >
                <Text numberOfLines={1} ellipsizeMode="tail" style={styles.optionLabel}>
                  {t(option.label)}
                </Text>
              </CheckBoxItem>
            </View>
          ))}
        </View>
        <Text style={styles.tip} size={12} color={theme['c-font-label']}>
          {t('setting_backup_all_tip')}
        </Text>
        <View style={styles.actions}>
          <Button onPress={() => run('import')}>{t('setting_backup_part_import_list')}</Button>
          <Button onPress={() => run('export')}>{t('setting_backup_part_export_list')}</Button>
        </View>
      </SubTitle>
      <ListImportExport ref={listImportExportRef} />
    </>
  )
})

const styles = StyleSheet.create({
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginLeft: -25,
    marginBottom: 2,
  },
  option: {
    width: '50%',
    minHeight: 30,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  optionSecond: {
    width: '70%',
    marginLeft: '-20%',
  },
  optionLabel: {
    flexShrink: 1,
  },
  tip: {
    marginBottom: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
})
