import { useState, useRef, useEffect } from 'react'
import { View } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import { createUserList } from '@/core/list'
import { createPlatformPlaylist, playlistPlatformName } from '@/core/platformPlaylists'
import { capturePlaylistAccount, isCurrentPlaylistAccount } from '@/core/platformPlaylistSession'
import listState from '@/store/list/state'

export default ({
  isEdit,
  onHide,
  playlistType,
}: {
  isEdit: boolean
  onHide: () => void
  playlistType: 'local' | 'wy' | 'tx' | 'kg'
}) => {
  const [text, setText] = useState('')
  const inputRef = useRef<InputType>(null)
  const t = useI18n()
  const submitting = useRef(false)

  useEffect(() => {
    if (isEdit) {
      submitting.current = false
      setText('')
      requestAnimationFrame(() => {
        inputRef.current?.focus()
      })
    }
  }, [isEdit])

  const handleSubmitEditing = async () => {
    if (submitting.current) return
    submitting.current = true
    onHide()
    const name = text.trim()
    if (!name.length) return

    if (playlistType !== 'local') {
      const account = capturePlaylistAccount(playlistType)
      if (!account.cookie) {
        toast(t('platform_login_first'))
        return
      }
      try {
        const created = await createPlatformPlaylist(account, name, () => {
          toast(t('list_update_error', { name: t(playlistPlatformName[playlistType]) }))
        })
        if (created) toast(t('playlist_created'))
      } catch (err: unknown) {
        if (isCurrentPlaylistAccount(account))
          toast(t('op_failed_colon', { message: err instanceof Error ? err.message : String(err) }))
      }
    } else {
      if (
        listState.userList.some((l) => l.name == name) &&
        !(await confirmDialog({
          message: global.i18n.t('list_duplicate_tip'),
        }))
      )
        return
      void createUserList(listState.userList.length, [
        { id: `userlist_${Date.now()}`, name, locationUpdateTime: null, origin: 'created' },
      ])
    }
  }
  return isEdit ? (
    <View style={styles.imputContainer}>
      <Input
        placeholder={t('list_create_input_placeholder')}
        value={text}
        onChangeText={setText}
        ref={inputRef}
        onBlur={handleSubmitEditing}
        onSubmitEditing={handleSubmitEditing}
        style={styles.input}
      />
    </View>
  ) : null
}

const styles = createStyle({
  imputContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
    paddingBottom: 10,
  },
  input: {
    flex: 1,
    fontSize: 14,
    borderRadius: 4,
    textAlign: 'center',
    height: '100%',
  },
})
