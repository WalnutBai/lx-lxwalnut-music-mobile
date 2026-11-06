import { memo, useMemo } from 'react'
import { View } from 'react-native'
import Button from '@/components/common/Button'
import ListControlPanel from '@/components/ListControlPanel'

import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { findCollectedList, handleCollect, handlePlay } from './listAction'
import { playList } from '@/core/player/player'
import songlistState from '@/store/songlist/state'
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
    onBatchOperate,
    useLocalData = false,
    ...overrides
  }: ActionBarProps) => {
    const theme = useTheme()
    const t = useI18n()
    const info = useListInfo()
    const myList = useMyList()

    const localCollected = useMemo(() => {
      const collected = findCollectedList(info.id, info.source)
      return !!collected && myList.some((l) => l.id === collected.id)
    }, [myList, info.id, info.source])
    const isCollected = isCollectedOverride ?? localCollected

    const handlePlayAll = () => {
      if (!songlistState.listDetailInfo.list.length) {
        toast('歌单加载失败，请返回重试')
        return
      }
      if (useLocalData) {
        void playList(songlistState.listDetailInfo.id, 0)
        return
      }
      void handlePlay(info.id, info.source, songlistState.listDetailInfo.list)
    }

    const handleCollection = () => {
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

    return (
      <View style={styles.container}>
        <Button onPress={overrides.onLeftPress ?? handleCollection} style={styles.controlBtn}>
          <Text style={{ ...styles.controlBtnText, color: theme['c-button-font'] }}>
            {overrides.leftLabel ?? t(isCollected ? 'update_songlist' : 'collect_songlist')}
          </Text>
        </Button>
        <Button onPress={overrides.onMiddlePress ?? handlePlayAll} style={styles.controlBtn}>
          <Text style={{ ...styles.controlBtnText, color: theme['c-button-font'] }}>
            {overrides.middleLabel ?? t('play_all')}
          </Text>
        </Button>
        {hideBack ? null : (
          <Button onPress={overrides.onRightPress ?? onBack} style={styles.controlBtn}>
            <Text style={{ ...styles.controlBtnText, color: theme['c-button-font'] }}>
              {overrides.rightLabel ?? t('back')}
            </Text>
          </Button>
        )}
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
  },
  controlBtn: {
    flexGrow: 1,
    flexShrink: 1,
    width: '25%',
    paddingTop: 12,
    paddingBottom: 12,
    paddingLeft: 10,
    paddingRight: 10,
  },
  controlBtnText: {
    fontSize: 13,
    textAlign: 'center',
  },
})
