import { useCallback, useEffect, useMemo, useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import { useMyList } from '@/store/list/hook'
import { AddListRow, NewListRow } from './AddListRow'
import CreateUserList from './CreateUserList'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import {
  useWySubscribedPlaylists,
  useWyUid,
  useTxSubscribedPlaylists,
  useKgSubscribedPlaylists,
} from '@/store/user/hook.ts'
import {
  setTxSubscribedPlaylists,
  setKgSubscribedPlaylists,
  setWySubscribedPlaylists,
} from '@/store/user/action'
import wyUserApi from '@/utils/musicSdk/wy/user'
import txUserApi from '@/utils/musicSdk/tx/user'
import { getUserPlaylists as getKgUserPlaylists } from '@/utils/musicSdk/kg/utils/api'
import settingState from '@/store/setting/state'
import { log } from '@/utils/log'

export const ListHead = ({ count }: { count: number }) => {
  const { ak, s } = useAk()
  return (
    <View style={{ height: s(30), flexDirection: 'row', alignItems: 'center' }}>
      <Text size={11} style={{ fontWeight: '700', color: ak.fgMuted }}>
        目标列表
      </Text>
      <Text
        size={9}
        style={{
          marginLeft: s(8),
          fontFamily: 'monospace',
          letterSpacing: s(1),
          color: ak.fgSubtle,
        }}
      >
        LISTS
      </Text>
      <View
        style={{
          flexGrow: 1,
          height: StyleSheet.hairlineWidth,
          marginHorizontal: s(8),
          backgroundColor: ak.border,
        }}
      />
      <Text
        size={9}
        style={{ fontFamily: 'monospace', fontWeight: '700', color: ak.accent }}
      >
        {String(count).padStart(2, '0')}
      </Text>
    </View>
  )
}

export default ({
  musicInfo,
  onPress,
  playlistType,
  selectedId,
  selectedIds,
  keyword = '',
}: {
  musicInfo: LX.Music.MusicInfo
  onPress: (listInfo: LX.List.MyListInfo) => void
  playlistType: 'local' | 'wy' | 'tx' | 'kg'
  selectedId?: string
  selectedIds?: string[]
  keyword?: string
}) => {
  const { ak, s } = useAk()
  const localLists = useMyList()
  const onlinePlaylists = useWySubscribedPlaylists()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()
  const uid = useWyUid()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)

  const refreshOnlinePlaylists = useCallback(
    async (type: 'wy' | 'tx' | 'kg') => {
      if (isRefreshing) return
      setIsRefreshing(true)
      try {
        if (type === 'wy') {
          const cookie = settingState.setting['common.wy_cookie']
          if (!cookie) return
          const wyUid = await wyUserApi.getUid(cookie)
          if (!wyUid) return
          const playlists = await wyUserApi.getUserPlaylists(wyUid, cookie)
          const formatted = playlists.map((p: any) => ({
            id: p.id,
            userId: p.userId || p.creator?.userId,
            name: p.name,
            coverImgUrl: p.coverImgUrl || p.picUrl || '',
            trackCount: p.trackCount || 0,
            description: p.description || '',
            creator: p.creator,
          }))
          setWySubscribedPlaylists(formatted)
        } else if (type === 'tx') {
          const cookie = settingState.setting['common.tx_cookie']
          if (!cookie) return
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
        } else if (type === 'kg') {
          const cookie = settingState.setting['common.kg_cookie']
          if (!cookie) return
          const result = await getKgUserPlaylists(cookie)
          if (result.success && result.data) {
            const allPlaylists = [
              ...(result.data.createdList || []),
              ...(result.data.collectedList || []),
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
        }
      } catch (err: any) {
        log.warn(
          `LIBRARY playlist_refresh_failed platform=${type} reason=${err?.message ?? 'unknown'} action=keep_old`
        )
      } finally {
        setIsRefreshing(false)
      }
    },
    [isRefreshing]
  )

  useEffect(() => {
    if (playlistType !== 'local') {
      void refreshOnlinePlaylists(playlistType)
    }
  }, [playlistType])

  const allList = useMemo(() => {
    if (playlistType === 'wy') {
      return onlinePlaylists.filter((p) => String(p.userId) === String(uid))
    }
    if (playlistType === 'tx') {
      return txPlaylists
    }
    if (playlistType === 'kg') {
      return kgPlaylists
        .filter((p) => !p.isCollected)
        .map((p) => ({
          id: `kg__${p.listid}`,
          listid: p.listid,
          name: p.name,
          avatar: p.cover,
          songCount: p.songCount,
        }))
    }
    return localLists
  }, [playlistType, localLists, onlinePlaylists, uid, txPlaylists, kgPlaylists])

  const visibleList = useMemo(() => {
    const k = keyword.trim().toLowerCase()
    if (!k) return allList
    return allList.filter((p: any) => String(p.name ?? '').toLowerCase().includes(k))
  }, [allList, keyword])

  return (
    <ScrollView
      style={{ flexGrow: 0, flexShrink: 1, maxHeight: 360 }}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
    >
      <View style={{ paddingHorizontal: s(12) }}>
        <ListHead count={visibleList.length} />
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
          {visibleList.map((info, index) => (
            <AddListRow
              key={info.id}
              info={info as LX.List.MyListInfo}
              index={index}
              musicInfo={musicInfo}
              selected={(selectedId != null && String(info.id) === selectedId) || (selectedIds != null && selectedIds.includes(String(info.id)))}
              onPress={onPress}
            />
          ))}
          {visibleList.length % 2 === 1 ? <View style={{ width: '50%' }} /> : null}
        </View>
      </View>
    </ScrollView>
  )
}
