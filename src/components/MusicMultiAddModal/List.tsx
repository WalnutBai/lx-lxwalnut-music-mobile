import { useOnDemandPlatformPlaylists } from '@/store/user/hook'
import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import { useMyList } from '@/store/list/hook'
import { MultiAddListRow, NewListRow } from '../MusicAddModal/AddListRow'
import CreateUserList from '../MusicAddModal/CreateUserList'
import { ListHead } from '../MusicAddModal/List'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import {
  useWySubscribedPlaylists,
  useWyUid,
  useTxSubscribedPlaylists,
  useKgSubscribedPlaylists,
} from '@/store/user/hook'

export default ({
  listId,
  onPress,
  playlistType,
  selectedId,
}: {
  listId: string
  onPress: (listInfo: LX.List.MyListInfo) => void
  playlistType: 'local' | 'wy' | 'tx' | 'kg'
  selectedId?: string
}) => {
  const { ak, s } = useAk()
  const localLists = useMyList()
  const onlinePlaylists = useWySubscribedPlaylists()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()
  const uid = useWyUid()
  const [creating, setCreating] = useState(false)
  useOnDemandPlatformPlaylists(playlistType, { createdOnly: true })

  const allList = useMemo(() => {
    let sourceList
    if (playlistType === 'wy') {
      sourceList = onlinePlaylists.filter((p) => String(p.userId) === String(uid))
    } else if (playlistType === 'tx') {
      sourceList = txPlaylists.filter((p) => !p.isCollected)
    } else if (playlistType === 'kg') {
      sourceList = kgPlaylists
        .filter((p) => !p.isCollected)
        .map((p) => ({ ...p, id: `kg__${p.listid}` }))
    } else {
      sourceList = localLists
    }
    return sourceList.filter((l) => l.id != listId)
  }, [playlistType, localLists, onlinePlaylists, uid, listId, txPlaylists, kgPlaylists])

  return (
    <ScrollView
      style={{ flexGrow: 0, flexShrink: 1, maxHeight: 360 }}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
    >
      <View style={{ paddingHorizontal: s(12) }} onStartShouldSetResponder={() => true}>
        <ListHead count={allList.length} />
        {creating ? (
          <CreateUserList
            inline
            isEdit
            playlistType={playlistType}
            onHide={() => {
              setCreating(false)
            }}
          />
        ) : (
          <NewListRow
            onPress={() => {
              setCreating(true)
            }}
          />
        )}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: ak.border,
            marginBottom: s(4),
          }}
        >
          {allList.map((info, index) => (
            <MultiAddListRow
              key={info.id}
              info={info as LX.List.MyListInfo}
              index={index}
              selected={selectedId != null && String(info.id) === selectedId}
              onPress={onPress}
            />
          ))}
          {allList.length % 2 === 1 ? <View style={{ width: '50%' }} /> : null}
        </View>
      </View>
    </ScrollView>
  )
}
