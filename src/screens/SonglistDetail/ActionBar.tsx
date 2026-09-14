import { memo, useMemo } from 'react'
import { View } from 'react-native'
import Button from '@/components/common/Button'

import { createStyle, toast } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from '@/components/common/Text'
import { findCollectedList, handleCollect, handlePlay } from './listAction'
import songlistState from '@/store/songlist/state'
import { useI18n } from '@/lang'
import { useListInfo } from './state'
import { useMyList } from '@/store/list/hook'

export interface ActionBarProps {
  onBack: () => void
  leftLabel?: string
  onLeftPress?: () => void
  middleLabel?: string
  onMiddlePress?: () => void
  rightLabel?: string
  onRightPress?: () => void
}

export default memo(({ onBack, ...overrides }: ActionBarProps) => {
  const theme = useTheme()
  const t = useI18n()
  const info = useListInfo()
  // 订阅「我的列表」，收藏成功后按钮文案要立刻从「收藏歌单」变成「更新歌单」
  const myList = useMyList()

  const isCollected = useMemo(() => {
    const collected = findCollectedList(info.id, info.source)
    return !!collected && myList.some((l) => l.id === collected.id)
  }, [myList, info.id, info.source])

  const handlePlayAll = () => {
    if (!songlistState.listDetailInfo.list.length) {
      toast('歌单加载失败，请返回重试')
      return
    }
    void handlePlay(info.id, info.source, songlistState.listDetailInfo.list)
  }

  const handleCollection = () => {
    const name = songlistState.listDetailInfo.info?.name || info.name || '未命名歌单'
    void handleCollect(info.id, info.source, name)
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
      <Button onPress={overrides.onRightPress ?? onBack} style={styles.controlBtn}>
        <Text style={{ ...styles.controlBtnText, color: theme['c-button-font'] }}>
          {overrides.rightLabel ?? t('back')}
        </Text>
      </Button>
    </View>
  )
})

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
