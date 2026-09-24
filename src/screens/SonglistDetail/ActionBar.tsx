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

export interface ActionBarProps {
  onBack: () => void
  leftLabel?: string
  onLeftPress?: () => void
  middleLabel?: string
  onMiddlePress?: () => void
  rightLabel?: string
  onRightPress?: () => void
  /**
   * 隐藏内置的「返回」按钮。
   * 歌单详情页改为整屏独立页面后，返回由页头左上角的浮动返回键承担，
   * 这里再留一个文字返回键就重复了（要求「只显示一个返回键」）。
   */
  hideBack?: boolean
  /**
   * 渲染形态。
   * - `bar`（默认）：单行按钮条。歌单详情页旧版用它，「我的歌单」页（`Header.tsx`）仍复用。
   * - `panel`：卡片控制容器（播放全部 + 收藏歌单 + 歌曲数 + 批量操作）。
   *   ⚠️ 排布本体在 `components/ListControlPanel.tsx`（专辑详情页共用同一份），
   *   本文件只负责把歌单侧的播放/收藏逻辑接上去，**不要再往这里写排布**。
   */
  variant?: 'bar' | 'panel'
  /** `panel` 形态下显示的歌曲数（由页面头部传入的详情总数为准） */
  songCount?: number
  /** `panel` 形态下「批量操作」的回调（歌单详情页里进入多选模式） */
  onBatchOperate?: () => void
  /**
   * `panel` 形态下「搜索歌单中的歌曲」的回调。
   * ⚠️ 2026-09-17：由头部歌单名右侧挪到「批量操作」后面（同一组操作按钮聚在一起，头部只留名称）。
   * 不传就不渲染这个按钮。
   */
  onSearchPress?: () => void
  /**
   * `panel` 形态下「收藏到在线平台」的回调（如把当前歌单收藏到网易云账号）。
   * ⚠️ 与第一行的「收藏歌单」**不是同一件事**：第一行收藏到本地「我的列表」，这个是收藏到歌单所属的在线平台。
   * ⚠️ 2026-09-17：由头部歌单名右侧的爱心挪到右端操作组里「批量操作」左边（原位置离歌单名太远，看着零散）。
   * 不传就不渲染这个按钮 —— 只有支持在线收藏的平台（目前是网易）才传。
   */
  onSubscribePress?: () => void
  /** `panel` 形态下是否已收藏到在线平台（决定爱心实心 / 空心） */
  isSubscribed?: boolean
  /** 本地数据模式（我的列表-链接导入歌单）：播放全部直接按本地列表 id 播放，不走在线完整歌单拉取 */
  useLocalData?: boolean
}

export default memo(({
  onBack,
  hideBack = false,
  variant = 'bar',
  songCount = 0,
  onBatchOperate,
  useLocalData = false,
  ...overrides
}: ActionBarProps) => {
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
    // 本地数据模式（链接导入歌单）：与本地列表一致，直接按本地列表 id 播放。
    // 不能走 handlePlay —— 它会把本地列表 id 当在线 pid 去 getListDetailAll 拉「完整歌单」，
    // 成功时还会把播放队列替换成在线表，与界面上的本地副本错位（点击 A 歌播出 B 歌）。2026-09-24 修复。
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

  /**
   * 卡片控制容器形态（歌单详情页）。
   * ⚠️ 排布随屏幕方向变，但逻辑只有一份（下面共用同一份 handlePlayAll / handleCollection / isCollected）：
   *   - 竖屏：双排 —— 第一行「播放全部（实心主色）+ 收藏/更新歌单」，第二行「歌曲数 + 批量操作」；
   *   - 横屏：单排 —— 横屏本来就宽、竖向空间紧张，四项压成一条线，省掉一整行高度。
   * 注意第一行的「收藏」是收藏到本地「我的列表」，与右端操作组里的「收藏到在线平台」（`onSubscribePress`）不是同一件事。
   */
  if (variant === 'panel') {
    /*
      卡片控制容器本体已抽到 `components/ListControlPanel.tsx`（专辑详情页也在用同一份），
      这里只做「歌单侧接线」：把播放全部 / 收藏到本地「我的列表」/ 已收藏判断 / 文案接上去。
      ⚠️ 不要在页面或本文件里再写一份排布，排布只有 ListControlPanel 那一份。
    */
    return (
      <ListControlPanel
        songCount={songCount}
        onPlayAll={overrides.onMiddlePress ?? handlePlayAll}
        playLabel={overrides.middleLabel}
        onCollect={overrides.onLeftPress ?? handleCollection}
        collectLabel={
          overrides.leftLabel ?? t(isCollected ? 'update_songlist' : 'collect_songlist')
        }
        isCollected={isCollected}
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
