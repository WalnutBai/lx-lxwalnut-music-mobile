import ChoosePath, { type ChoosePathType } from '@/components/common/ChoosePath'
import { LXM_FILE_EXT_RXP } from '@/config/constant'
import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { handleExportList, handleImportList } from './actions'
import { addBackupRecord } from './history'

const BACKUP_FILE_EXTENSIONS = [...LXM_FILE_EXT_RXP, 'zip']

export interface ListImportExportType {
  import: (selection: LX.ConfigFile.BackupSelection) => void
  export: (selection: LX.ConfigFile.BackupSelection) => void
}

interface SelectInfo {
  action: 'import' | 'export'
  selection: LX.ConfigFile.BackupSelection
}

const initialSelection: LX.ConfigFile.BackupSelection = {
  lists: true,
  playStats: true,
  downloadTasks: true,
  settings: true,
  themes: true,
  images: true,
  cookies: false,
  webAccounts: true,
}

export default forwardRef<ListImportExportType, {}>((props, ref) => {
  const [visible, setVisible] = useState(false)
  const choosePathRef = useRef<ChoosePathType>(null)
  const selectInfoRef = useRef<SelectInfo>({ action: 'import', selection: initialSelection })

  useImperativeHandle(ref, () => ({
    import(selection) {
      selectInfoRef.current = { action: 'import', selection: { ...selection } }
      const show = () =>
        choosePathRef.current?.show({
          title: global.i18n.t('setting_backup_all_import_desc'),
          dirOnly: false,
          filter: BACKUP_FILE_EXTENSIONS,
          multiple: true,
        })
      if (visible) show()
      else {
        setVisible(true)
        requestAnimationFrame(show)
      }
    },
    export(selection) {
      selectInfoRef.current = { action: 'export', selection: { ...selection } }
      const show = () =>
        choosePathRef.current?.show({
          title: global.i18n.t('setting_backup_all_export_desc'),
          dirOnly: true,
          filter: BACKUP_FILE_EXTENSIONS,
        })
      if (visible) show()
      else {
        setVisible(true)
        requestAnimationFrame(show)
      }
    },
  }))

  const onConfirmPath = (path: string) => {
    const { action, selection } = selectInfoRef.current
    if (action === 'import') handleImportList([path], selection)
    else {
      void handleExportList(path, selection).then((info) => {
        if (info) {
          void addBackupRecord({
            time: Date.now(),
            size: info.size,
            label: info.fileName,
            action: 'export',
          })
        }
      })
    }
  }

  const onConfirmMultiple = (paths: string[]) => {
    const { action, selection } = selectInfoRef.current
    if (action === 'import') handleImportList(paths, selection)
  }

  return visible ? (
    <ChoosePath
      ref={choosePathRef}
      onConfirm={onConfirmPath}
      onConfirmMultiple={onConfirmMultiple}
    />
  ) : null
})
