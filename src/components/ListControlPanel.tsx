import { memo } from 'react'
import { View, StyleSheet } from 'react-native'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useWindowSize } from '@/utils/hooks'
import { useSelectionUi } from '@/components/Selection/SelectionContext'

interface ListControlPanelProps {
  songCount?: number
  countText?: string
  onPlayAll: () => void
  playLabel?: string
  onCollect?: () => void
  collectLabel?: string
  isCollected?: boolean
  onAddToSheet?: () => void
  onBatchOperate?: () => void
  onSearchPress?: () => void
  onSubscribePress?: () => void
  isSubscribed?: boolean
}

export default memo(
  ({
    songCount = 0,
    countText,
    onPlayAll,
    playLabel,
    onCollect,
    collectLabel,
    isCollected = false,
    onAddToSheet,
    onBatchOperate,
    onSearchPress,
    onSubscribePress,
    isSubscribed = false,
  }: ListControlPanelProps) => {
    const theme = useTheme()
    const surface = useSurface()
    const t = useI18n()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const isLandscape = winWidth > winHeight
    const selectionUi = useSelectionUi()
    const inSelection = selectionUi?.active === true

    const countLabel = selectionUi?.active
      ? `${selectionUi.count} / ${selectionUi.total}`
      : (countText ?? (songCount > 0 ? `${songCount} 首歌曲` : ''))
    const countNode = countLabel ? (
      <Text
        style={[
          isLandscape ? styles.countTextInline : styles.countText,
          inSelection ? styles.countTextSelection : null,
        ]}
        size={inSelection ? 15 : 12}
        color={inSelection ? theme['c-font'] : theme['c-font-label']}
        numberOfLines={1}
      >
        {countLabel}
      </Text>
    ) : (
      <View style={isLandscape ? [styles.countText, styles.countTextInline] : styles.countText} />
    )

    const playBtn = (
      <Button onPress={onPlayAll} style={[styles.playBtn, { backgroundColor: theme['c-primary'] }]}>
        <Icon name="play" color={theme['c-on-primary']} size={15} />
        <Text style={styles.btnText} size={14} color={theme['c-on-primary']} numberOfLines={1}>
          {playLabel ?? t('play_all')}
        </Text>
      </Button>
    )

    const collectBtn = onCollect ? (
      <Button
        onPress={onCollect}
        style={[
          styles.collectBtn,
          {
            backgroundColor: surface.elevated,
            borderColor: surface.border,
          },
        ]}
      >
        <Icon
          name={isCollected ? 'love-filled' : 'love'}
          color={isCollected ? theme['c-liked'] : theme['c-font-label']}
          size={15}
        />
        <Text
          style={styles.btnText}
          size={14}
          color={isCollected ? theme['c-liked'] : theme['c-font']}
          numberOfLines={1}
        >
          {collectLabel ?? t('collect')}
        </Text>
      </Button>
    ) : null

    const addToSheetBtn = onAddToSheet ? (
      <Button onPress={onAddToSheet} style={styles.actionBtn}>
        <Icon name="add_folder" color={theme['c-font-label']} size={15} />
      </Button>
    ) : null

    const batchBtn = selectionUi?.active ? (
      <Button onPress={selectionUi.onExit} style={styles.actionBtn}>
        <Icon name="close" color={theme['c-font-label']} size={15} />
      </Button>
    ) : onBatchOperate ? (
      <Button onPress={onBatchOperate} style={styles.actionBtn}>
        <Icon name="checkbox-marked" color={theme['c-font-label']} size={15} />
      </Button>
    ) : null

    const searchBtn = onSearchPress ? (
      <Button onPress={onSearchPress} style={styles.actionBtn}>
        <Icon name="search-2" color={theme['c-font-label']} size={15} />
      </Button>
    ) : null

    const subscribeBtn = onSubscribePress ? (
      <Button onPress={onSubscribePress} style={styles.actionBtn}>
        <Icon
          name={isSubscribed ? 'love-filled' : 'love'}
          color={isSubscribed ? theme['c-liked'] : theme['c-font-label']}
          size={17}
        />
      </Button>
    ) : null

    const actionGroup = (
      <View style={styles.actionGroup}>
        {subscribeBtn}
        {searchBtn}
        {addToSheetBtn}
        {batchBtn}
      </View>
    )

    return (
      <View
        style={[styles.panel, { backgroundColor: surface.surface, borderColor: surface.border }]}
      >
        {isLandscape ? (
          <View style={styles.mainRow}>
            {playBtn}
            {collectBtn}
            {countNode}
            {actionGroup}
          </View>
        ) : (
          <>
            <View style={styles.mainRow}>
              {playBtn}
              {collectBtn}
            </View>
            <View style={styles.subRow}>
              {countNode}
              {actionGroup}
            </View>
          </>
        )}
      </View>
    )
  }
)

const styles = createStyle({
  panel: {
    width: '100%',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  mainRow: {
    flexDirection: 'row',
  },
  playBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  collectBtn: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    marginLeft: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  btnText: {
    marginLeft: 6,
    flexShrink: 1,
  },
  countText: {
    flexShrink: 1,
  },
  countTextSelection: {
    fontWeight: 'bold',
  },
  countTextInline: {
    flex: 1,
    marginLeft: 12,
    marginRight: 12,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    flexShrink: 0,
  },
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
})
