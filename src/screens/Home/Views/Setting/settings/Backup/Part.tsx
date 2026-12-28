import { memo, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'

import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { toast } from '@/utils/tools'
import { getData, saveData } from '@/plugins/storage'
import { useAk } from '../../prts/useAk'
import AkButton from '../../prts/AkButton'
import CheckGrid, { type CheckGridItem } from './CheckGrid'
import ListImportExport, { type ListImportExportType } from './ListImportExport'

const SELECTION_STORAGE_KEY = 'backup_part_selection'

const INITIAL_SELECTION: LX.ConfigFile.BackupSelection = {
  lists: true,
  playStats: true,
  downloadTasks: false,
  settings: true,
  userApis: true,
  themes: true,
  images: true,
  cookies: false,
  webAccounts: false,
}

const OPTIONS: Array<{
  key: keyof LX.ConfigFile.BackupSelection
  label: keyof Message
  labelEn: string
}> = [
  { key: 'lists', label: 'setting_backup_option_lists', labelEn: 'lists' },
  { key: 'playStats', label: 'setting_backup_option_play_stats', labelEn: 'stats' },
  { key: 'settings', label: 'setting_sync_webdav_system_settings', labelEn: 'config' },
  { key: 'userApis', label: 'setting_sync_webdav_custom_sources', labelEn: 'sources' },
  { key: 'themes', label: 'setting_backup_option_themes', labelEn: 'theme' },
  { key: 'images', label: 'setting_backup_option_images', labelEn: 'images' },
  { key: 'cookies', label: 'setting_backup_option_cookies', labelEn: 'cookie' },
]

let cachedSelection: LX.ConfigFile.BackupSelection | null = null
const selectionReady = getData<LX.ConfigFile.BackupSelection>(SELECTION_STORAGE_KEY)
  .then((saved) => (cachedSelection = {
    ...INITIAL_SELECTION,
    ...(saved ?? {}),
    downloadTasks: false,
    userApis: saved?.userApis ?? saved?.settings ?? INITIAL_SELECTION.userApis,
  }))
  .catch(() => (cachedSelection = { ...INITIAL_SELECTION }))

export default memo(() => {
  const t = useI18n()
  const { s } = useAk()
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

  const items: CheckGridItem[] = OPTIONS.map((option) => ({
    key: option.key,
    label: t(option.label),
    labelEn: option.labelEn,
    value: selection[option.key],
    onChange: (check) => toggle(option.key, check),
  }))

  return (
    <>
      <CheckGrid items={items} />

      <View style={{ flexDirection: 'row', paddingHorizontal: s(12), paddingVertical: s(5) }}>
        <View style={{ flex: 1, marginRight: s(8) }}>
          <AkButton
            size="md"
            stretch
            accessibilityLabel={t('setting_backup_part_import_list')}
            onPress={() => {
              run('import')
            }}
          >
            {t('setting_backup_part_import_list')}
          </AkButton>
        </View>
        <View style={{ flex: 1 }}>
          <AkButton
            size="md"
            stretch
            variant="primary"
            accessibilityLabel={t('setting_backup_part_export_list')}
            onPress={() => {
              run('export')
            }}
          >
            {t('setting_backup_part_export_list')}
          </AkButton>
        </View>
      </View>

      <ListImportExport ref={listImportExportRef} />
    </>
  )
})
