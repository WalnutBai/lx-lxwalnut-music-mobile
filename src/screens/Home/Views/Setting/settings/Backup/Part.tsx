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

// 「数据备份」勾选状态持久化：以前只存在组件内存里，改完重启就回到默认 7 项（Cookie 被取消勾选）。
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

export default memo(() => {
  const t = useI18n()
  const theme = useTheme()
  const listImportExportRef = useRef<ListImportExportType>(null)
  const [selection, setSelection] = useState(INITIAL_SELECTION)
  // 读取完成前不要把初始值回写，否则会覆盖掉磁盘上的用户选择
  const loadedRef = useRef(false)

  useEffect(() => {
    let canceled = false
    void getData<LX.ConfigFile.BackupSelection>(SELECTION_STORAGE_KEY)
      .then((saved) => {
        if (canceled) return
        // 与默认值取并集：以后新增备份项时，旧存档不会缺字段
        setSelection({ ...INITIAL_SELECTION, ...(saved ?? {}) })
        loadedRef.current = true
      })
      .catch(() => {
        if (!canceled) loadedRef.current = true
      })
    return () => {
      canceled = true
    }
  }, [])

  useEffect(() => {
    if (!loadedRef.current) return
    void saveData(SELECTION_STORAGE_KEY, selection)
  }, [selection])

  const toggle = (key: keyof LX.ConfigFile.BackupSelection, check: boolean) => {
    setSelection((current) => ({ ...current, [key]: check }))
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
