import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Keyboard, ScrollView, View } from 'react-native'

import Dialog, { type DialogType } from '@/components/common/Dialog'
import { useI18n } from '@/lang'
import settingState from '@/store/setting/state'
import { updateSetting } from '@/core/common'
import { confirmDialog, toast } from '@/utils/tools'
import { testConnection } from '@/utils/webdav'
import AkButton from '../../prts/AkButton'
import { useAk } from '../../prts/useAk'
import AkField from './AkField'

export interface WebDAVConfigDialogType {
  open: () => void
}

const readConfig = () => {
  const settings = settingState.setting
  return {
    'sync.webdav.url': settings['sync.webdav.url'],
    'sync.webdav.username': settings['sync.webdav.username'],
    'sync.webdav.password': settings['sync.webdav.password'],
    'sync.webdav.path': settings['sync.webdav.path'],
  }
}

type SaveTask = { controller: AbortController; confirming?: Promise<void> }

export default forwardRef<WebDAVConfigDialogType>((_, ref) => {
  const { s } = useAk()
  const t = useI18n()
  const dialogRef = useRef<DialogType>(null)
  const taskRef = useRef<SaveTask | null>(null)
  const [draft, setDraft] = useState(readConfig)
  const [saving, setSaving] = useState(false)

  useImperativeHandle(ref, () => ({
    open() {
      if (taskRef.current) return
      setDraft(readConfig())
      dialogRef.current?.setVisible(true)
    },
  }))

  useEffect(() => () => {
    taskRef.current?.controller.abort()
    taskRef.current = null
  }, [])

  const change = (key: keyof typeof draft) => (value: string) => {
    if (!taskRef.current) setDraft(current => ({ ...current, [key]: value }))
  }

  const close = () => dialogRef.current?.setVisible(false)
  const requestCancel = () => {
    const task = taskRef.current
    if (!task) {
      close()
      return
    }
    if (task.confirming) return
    task.confirming = confirmDialog({
      message: t('setting_sync_webdav_cancel_save_message'),
      cancelButtonText: t('setting_sync_webdav_continue_wait'),
      confirmButtonText: t('setting_sync_webdav_cancel_save'),
    }).then(cancel => {
      if (taskRef.current !== task) return
      task.confirming = undefined
      if (!cancel) return
      taskRef.current = null
      task.controller.abort()
      setSaving(false)
      close()
    })
  }

  const save = async () => {
    if (taskRef.current) return
    const task: SaveTask = { controller: new AbortController() }
    taskRef.current = task
    setSaving(true)
    Keyboard.dismiss()
    let passed = false
    let reason = ''
    try {
      await testConnection({
        url: draft['sync.webdav.url'],
        username: draft['sync.webdav.username'],
        password: draft['sync.webdav.password'],
        path: draft['sync.webdav.path'],
      }, task.controller.signal)
      passed = true
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error)
    }

    // Keep the result pending until the user's cancellation decision is known.
    if (task.confirming) await task.confirming
    if (taskRef.current !== task) return
    taskRef.current = null
    setSaving(false)
    if (!passed) {
      toast(t('setting_sync_webdav_save_failed', { reason }), 'long')
      return
    }
    updateSetting(draft)
    close()
    toast(t('setting_sync_webdav_save_success'))
  }

  return (
    <Dialog ref={dialogRef} title={t('setting_sync_webdav_config')} width="86%" onRequestHide={requestCancel}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
        <AkField
          label={t('setting_sync_webdav_url')}
          value={draft['sync.webdav.url']}
          onChangeText={change('sync.webdav.url')}
          placeholder="https://example.com/webdav"
          icon="server"
          keyboardType="url"
          disabled={saving}
        />
        <AkField
          label={t('setting_sync_webdav_username')}
          value={draft['sync.webdav.username']}
          onChangeText={change('sync.webdav.username')}
          placeholder={t('setting_sync_webdav_username_placeholder')}
          icon="artist"
          disabled={saving}
        />
        <AkField
          label={t('setting_sync_webdav_password')}
          value={draft['sync.webdav.password']}
          onChangeText={change('sync.webdav.password')}
          placeholder={t('setting_sync_webdav_password_placeholder')}
          icon="sync-password"
          secure
          disabled={saving}
        />
        <AkField
          label={t('setting_sync_webdav_path')}
          value={draft['sync.webdav.path']}
          onChangeText={change('sync.webdav.path')}
          placeholder={t('setting_sync_webdav_path_placeholder')}
          icon="folder"
          keyboardType="url"
          disabled={saving}
        />
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: s(8), padding: s(12) }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AkButton stretch onPress={requestCancel}>{t('cancel')}</AkButton>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AkButton stretch variant="primary" disabled={saving} onPress={() => { void save() }}>
            {t(saving ? 'setting_sync_webdav_testing_save' : 'setting_sync_webdav_test_save')}
          </AkButton>
        </View>
      </View>
    </Dialog>
  )
})
