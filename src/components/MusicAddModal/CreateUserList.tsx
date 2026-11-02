import { useState, useRef, useEffect } from 'react'
import { View } from 'react-native'
import Input, { type InputType } from '@/components/common/Input'
import { confirmDialog, createStyle, toast } from '@/utils/tools'
import { useI18n } from '@/lang'
import { createUserList } from '@/core/list'
import listState from '@/store/list/state'
import wyApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import {
  addWySubscribedPlaylist,
  setTxSubscribedPlaylists,
  setKgSubscribedPlaylists,
} from '@/store/user/action'
import { useWyUid } from '@/store/user/hook'
import {
  subscribePlaylist as kgCreatePlaylist,
  getUserPlaylists as getKgUserPlaylists,
} from '@/utils/musicSdk/kg/utils/api'
import settingState from '@/store/setting/state'

const cookieToJson = (cookie: string) => {
  const obj: Record<string, string> = {}
  cookie.split('; ').forEach((item) => {
    const [key, val] = item.split('=')
    if (key) obj[key.trim()] = val || ''
  })
  return obj
}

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
  const uid = useWyUid()

  useEffect(() => {
    if (isEdit) {
      setText('')
      requestAnimationFrame(() => {
        inputRef.current?.focus()
      })
    }
  }, [isEdit])

  const handleSubmitEditing = async () => {
    onHide()
    const name = text.trim()
    if (!name.length) return

    if (playlistType === 'wy') {
      if (!uid) {
        toast('请先登录网易云音乐')
        return
      }
      wyApi
        .createPlaylist(name)
        .then((playlist) => {
          toast('创建成功')
          addWySubscribedPlaylist({
            id: playlist.id,
            userId: playlist.userId,
            name: playlist.name,
            coverImgUrl: playlist.coverImgUrl,
            trackCount: playlist.trackCount,
          })
        })
        .catch((err) => {
          toast(`创建失败: ${err.message}`)
        })
    } else if (playlistType === 'tx') {
      const cookie = settingState.setting['common.tx_cookie']
      if (!cookie) {
        toast('请先登录QQ音乐')
        return
      }
      try {
        const result = await txUserApi.createPlaylist(name)
        if (result.success) {
          toast('创建成功')
          const playlists = await txUserApi.getUserPlaylists()
          const formatted = playlists.map((p: any) => ({
            id: `tx__${p.id}`,
            name: p.name,
            cover: p.cover,
            songCount: p.songCount,
            creator: { nickname: 'QQ音乐' },
            dirid: p.dirid,
            tid: p.tid,
            desc: p.desc,
            isFavorites: p.isFavorites,
            isCollected: p.isCollected,
          }))
          setTxSubscribedPlaylists(formatted)
        }
      } catch (err: any) {
        toast(`创建失败: ${err.message}`)
      }
    } else if (playlistType === 'kg') {
      const cookie = settingState.setting['common.kg_cookie']
      if (!cookie) {
        toast('请先登录酷狗音乐')
        return
      }
      try {
        const cookieObj = cookieToJson(cookie)
        const userid = Number(cookieObj.userid || cookieObj.KugooID || 0)
        if (!userid) {
          toast('请先登录酷狗音乐')
          return
        }
        const result = await kgCreatePlaylist(cookie, {
          name,
          list_create_userid: userid,
          list_create_listid: Date.now(),
          type: 0,
        })
        if (result.success) {
          toast('创建成功')
          const kgResult = await getKgUserPlaylists(cookie)
          if (kgResult.success && kgResult.data) {
            const allPlaylists = [
              ...(kgResult.data.createdList || []),
              ...(kgResult.data.collectedList || []),
            ]
            const formatted = allPlaylists.map((p: any) => ({
              id: p.id || `kg_${p.listid}`,
              listid: p.listid,
              name: p.name,
              cover: p.cover,
              songCount: p.songCount,
              desc: p.desc,
              isCollected: p.isCollected || false,
            }))
            setKgSubscribedPlaylists(formatted)
          }
        } else {
          toast(`创建失败: ${result.message}`)
        }
      } catch (err: any) {
        toast(`创建失败: ${err.message}`)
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
