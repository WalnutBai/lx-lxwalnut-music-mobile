import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { useSheetPalette } from '@/components/common/menu/sheetKit'

import Text from '@/components/common/Text'
import { getListMusics } from '@/core/list'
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
      <Text size={9} style={{ fontFamily: 'monospace', fontWeight: '700', color: ak.accent }}>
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
  multi = false,
  maxHeight,
  keyword = '',
  onContentHeight,
}: {
  musicInfo: LX.Music.MusicInfo
  onPress: (listInfo: LX.List.MyListInfo) => void
  playlistType: 'local' | 'wy' | 'tx' | 'kg'
  selectedId?: string
  selectedIds?: string[]
  multi?: boolean
  maxHeight?: number
  keyword?: string
  onContentHeight?: (height: number) => void
}) => {
  const { ak, s } = useAk()
  const { palette } = useSheetPalette()
  const localLists = useMyList()
  const onlinePlaylists = useWySubscribedPlaylists()
  const txPlaylists = useTxSubscribedPlaylists()
  const kgPlaylists = useKgSubscribedPlaylists()
  const uid = useWyUid()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [localCovers, setLocalCovers] = useState<Record<string, string>>({})
  const coverTriedRef = useRef<Set<string>>(new Set())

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
    return allList.filter((p: any) =>
      String(p.name ?? '')
        .toLowerCase()
        .includes(k)
    )
  }, [allList, keyword])

  const coverOf = (info: any): string | undefined =>
    info?.coverImgUrl ||
    info?.cover ||
    info?.avatar ||
    info?.picUrl ||
    localCovers[String(info?.id)] ||
    undefined

  const needsCoverOf = (info: any): boolean =>
    !info?.coverImgUrl && !info?.cover && !info?.avatar && !info?.picUrl

  useEffect(() => {
    if (playlistType !== 'local') return
    const pending = allList
      .filter((list: any) => {
        const id = String(list.id)
        if (coverTriedRef.current.has(id)) return false
        coverTriedRef.current.add(id)
        return needsCoverOf(list)
      })
      .map((list: any) => String(list.id))
    if (!pending.length) return
    let alive = true
    void Promise.all(
      pending.map(async (id) => {
        try {
          const musics = await getListMusics(id)
          const pic = musics[0]?.meta?.picUrl
          return [id, typeof pic === 'string' ? pic : ''] as const
        } catch {
          return [id, ''] as const
        }
      })
    ).then((entries) => {
      if (!alive) return
      const next: Record<string, string> = {}
      for (const [id, url] of entries) if (url) next[id] = url
      if (Object.keys(next).length) setLocalCovers((prev) => ({ ...prev, ...next }))
    })
    return () => {
      alive = false
    }
  }, [playlistType, allList])

  const countOf = (info: any): number | undefined =>
    typeof info?.trackCount === 'number'
      ? info.trackCount
      : typeof info?.songCount === 'number'
        ? info.songCount
        : undefined

  const card = {
    height: s(56),
    borderRadius: s(14),
    backgroundColor: palette.card,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: s(14),
    paddingHorizontal: s(14),
  }
  const coverBox = {
    width: s(36),
    height: s(36),
    borderRadius: s(8),
    overflow: 'hidden' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: palette.chip,
  }

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: s(12), marginBottom: s(6) }}>
        {creating ? (
          <CreateUserList
            inline
            isEdit
            playlistType={playlistType}
            onHide={() => setCreating(false)}
          />
        ) : (
          <Pressable
            onPress={() => setCreating(true)}
            accessibilityRole="button"
            style={({ pressed }) => [card, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={coverBox}>
              <Text size={17} color={ak.fgMuted}>
                +
              </Text>
            </View>
            <Text size={16} color={ak.fg} numberOfLines={1} style={{ fontWeight: '500' }}>
              新建歌单
            </Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        style={{ flexGrow: 0, flexShrink: 1, maxHeight: maxHeight ?? s(360) }}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        onContentSizeChange={(_, height) => {
          onContentHeight?.(height)
        }}
      >
        <View style={{ paddingHorizontal: s(12), gap: s(6) }}>
          {visibleList.map((info: any) => {
            const id = String(info.id)
            const selected = selectedIds
              ? selectedIds.includes(id)
              : selectedId != null && id === selectedId
            const cover = coverOf(info)
            const total = countOf(info)
            return (
              <Pressable
                key={id}
                onPress={() => onPress(info as LX.List.MyListInfo)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  card,
                  selected ? { borderWidth: 1, borderColor: ak.accent } : null,
                  { opacity: pressed ? 0.6 : 1 },
                ]}
              >
                <View style={coverBox}>
                  {cover ? (
                    <Image url={cover} style={{ width: '100%', height: '100%' }} />
                  ) : (
                    <Icon name="music_time" rawSize={s(20)} color={ak.fgMuted} />
                  )}
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text size={15} color={ak.fg} numberOfLines={1} style={{ fontWeight: '600' }}>
                    {info.name || '未命名列表'}
                  </Text>
                  {total != null ? (
                    <Text
                      size={12.5}
                      color={ak.fgMuted}
                      numberOfLines={1}
                      style={{ marginTop: s(3) }}
                    >
                      {total} 首歌曲
                    </Text>
                  ) : null}
                </View>
                {multi ? (
                  <View
                    style={{
                      width: s(22),
                      height: s(22),
                      borderRadius: s(11),
                      borderWidth: 1.5,
                      borderColor: selected ? ak.accent : ak.border,
                      backgroundColor: selected ? ak.accent : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {selected ? (
                      <View
                        style={{
                          width: s(8),
                          height: s(8),
                          borderRadius: s(4),
                          backgroundColor: ak.accentFg,
                        }}
                      />
                    ) : null}
                  </View>
                ) : null}
              </Pressable>
            )
          })}
        </View>
      </ScrollView>
    </View>
  )
}
