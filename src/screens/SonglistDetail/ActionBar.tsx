import { memo, useMemo } from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import ListControlPanel from '@/components/ListControlPanel'

import { createStyle, toast } from '@/utils/tools'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import Text from '@/components/common/Text'
import { findCollectedList, handleCollect, handlePlay, playLocalList } from './listAction'
import songlistState from '@/store/songlist/state'
import listState from '@/store/list/state'
import syncSourceList from '@/core/syncSourceList'
import { getListMusics } from '@/core/list'
import { useI18n } from '@/lang'
import { useListInfo } from './state'
import { useMyList } from '@/store/list/hook'

interface ActionBarProps {
  onBack: () => void
  leftLabel?: string
  onLeftPress?: () => void
  middleLabel?: string
  onMiddlePress?: () => void
  rightLabel?: string
  onRightPress?: () => void
  hideBack?: boolean
  variant?: 'bar' | 'panel'
  songCount?: number
  onAddToSheet?: () => void
  hideCollect?: boolean
  /**
   * Overrides the "collected" appearance.
   * 2026-11-05: the left button of a home-recommend playlist became "collect to platform", and
   * its collected state does not live in the local list, so the caller has to pass it in.
   */
  isCollectedOverride?: boolean
  collectIcon?: boolean
  onBatchOperate?: () => void
  onSearchPress?: () => void
  onSubscribePress?: () => void
  isSubscribed?: boolean
  useLocalData?: boolean
}

export default memo(
  ({
    onBack,
    hideBack = false,
    variant = 'bar',
    songCount = 0,
    onAddToSheet,
    hideCollect = false,
    isCollectedOverride,
    collectIcon,
    onBatchOperate,
    useLocalData = false,
    ...overrides
  }: ActionBarProps) => {
    const { ak } = useAk()
    const t = useI18n()
    const info = useListInfo()
    const myList = useMyList()

    const ownedCollected = useMemo(
      () => listState.userList.find((l) => l.id === info.id && l.origin === 'collected'),
      [info.id, myList]
    )
    const localCollected = useMemo(() => {
      if (ownedCollected) return true
      const collected = findCollectedList(info.id, info.source)
      return !!collected && myList.some((l) => l.id === collected.id)
    }, [myList, info.id, info.source, ownedCollected])
    const isCollected = isCollectedOverride ?? localCollected

    const handlePlayAll = () => {
      if (!songlistState.listDetailInfo.list.length) {
        if (useLocalData) {
          toast('歌单暂无歌曲')
          return
        }
        const total = Number(songCount) || Number(songlistState.listDetailInfo.total) || 0
        toast(total > 0 ? '歌单加载失败，请返回重试' : '歌单暂无歌曲')
        return
      }
      if (useLocalData) {
        void playLocalList(songlistState.listDetailInfo.id, songlistState.listDetailInfo.list, 0)
        return
      }
      void handlePlay(info.id, info.source, songlistState.listDetailInfo.list)
    }

    const handleCollection = () => {
      if (ownedCollected) {
        toast('正在更新歌单…')
        void syncSourceList(ownedCollected)
          .then(() => {
            toast('歌单已更新')
            void getListMusics(ownedCollected.id)
          })
          .catch((err: any) => {
            toast(`更新失败：${err?.message ?? err}`)
          })
        return
      }
      const name = songlistState.listDetailInfo.info?.name || info.name || '未命名歌单'
      void handleCollect(info.id, info.source, name)
    }

    if (variant === 'panel') {
      return (
        <ListControlPanel
          songCount={songCount}
          onPlayAll={overrides.onMiddlePress ?? handlePlayAll}
          playLabel={overrides.middleLabel}
          onCollect={hideCollect ? undefined : (overrides.onLeftPress ?? handleCollection)}
          collectLabel={
            overrides.leftLabel ?? t(isCollected ? 'update_songlist' : 'collect_songlist')
          }
          isCollected={isCollected}
          onAddToSheet={onAddToSheet}
          onBatchOperate={onBatchOperate}
          onSearchPress={overrides.onSearchPress}
          onSubscribePress={overrides.onSubscribePress}
          isSubscribed={overrides.isSubscribed}
        />
      )
    }

    const cells = [
      {
        key: 'collect',
        label: overrides.leftLabel ?? t(isCollected ? 'update_songlist' : 'collect_songlist'),
        onPress: overrides.onLeftPress ?? handleCollection,
      },
      {
        key: 'play',
        label: overrides.middleLabel ?? t('play_all'),
        onPress: overrides.onMiddlePress ?? handlePlayAll,
      },
      ...(hideBack
        ? []
        : [
            {
              key: 'back',
              label: overrides.rightLabel ?? t('back'),
              onPress: overrides.onRightPress ?? onBack,
            },
          ]),
    ]

    return (
      <View
        style={[styles.container, { borderTopColor: ak.borderSubtle, backgroundColor: ak.surface }]}
      >
        {cells.map((cell, index) => (
          <TouchableOpacity
            key={cell.key}
            accessibilityRole="button"
            accessibilityLabel={cell.label}
            activeOpacity={0.7}
            onPress={cell.onPress}
            style={[
              styles.cell,
              index < cells.length - 1 && {
                borderRightWidth: StyleSheet.hairlineWidth,
                borderRightColor: ak.borderSubtle,
              },
            ]}
          >
            <Text size={13} style={{ color: ak.fg, fontWeight: '500' }} numberOfLines={1}>
              {cell.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flexDirection: 'row',
    width: '100%',
    flexGrow: 0,
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  cell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
})
