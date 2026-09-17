import { memo } from 'react'
import { View, StyleSheet } from 'react-native'
import Button from '@/components/common/Button'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import { useI18n } from '@/lang'
import { useWindowSize } from '@/utils/hooks'

/**
 * 卡片控制容器（歌单详情页 / 专辑详情页共用）。
 *
 * ⚠️ 只有这一份实现：歌单详情页经 `SonglistDetail/ActionBar.tsx` 的 `variant="panel"` 进来，
 * 专辑详情页直接用它。两页只传自己的数据与回调，**不要**在页面里再写一份排布。
 *
 * ⚠️ 排布随屏幕方向变：
 *   - 竖屏：双排 —— 第一行「播放全部 + 收藏」，第二行「歌曲数 + 右端操作组」；
 *   - 横屏：单排 —— 四项压成一条线（横屏竖向空间紧张，省掉一整行高度）。
 *
 * ⚠️ 组件本身不碰 store / 上下文，纯展示 + 回调，所以两页都能直接用。
 */
export interface ListControlPanelProps {
  /** 歌曲数（0 或缺省时该位置留空占位，不显示文字） */
  songCount?: number
  /**
   * 计数文案，缺省「{songCount} 首歌曲」。
   * ⚠️ 歌手详情页「所有专辑」Tab 传「N 张专辑」—— 那里数的是专辑而不是歌曲，
   * 但卡片本体（按钮排布 / 高度）与歌曲侧完全一致，所以只换文案、不另写一套卡。
   */
  countText?: string
  /** 「播放全部」回调 */
  onPlayAll: () => void
  /** 「播放全部」文案，缺省走 `play_all` */
  playLabel?: string
  /**
   * 第一行「收藏」回调。
   * 歌单页 = 收藏到本地「我的列表」；专辑页 = 平台支持在线收藏时收藏到在线账号，否则收藏到本地。
   */
  onCollect?: () => void
  /** 第一行「收藏」文案（调用方按自己的收藏态给「收藏 xx / 更新 xx / 已收藏」） */
  collectLabel?: string
  /** 是否已收藏（决定爱心实心 / 空心与颜色） */
  isCollected?: boolean
  /** 「批量操作」回调（进入多选模式）；不传就不渲染 */
  onBatchOperate?: () => void
  /** 「搜索列表中的歌曲」回调；不传就不渲染 */
  onSearchPress?: () => void
  /**
   * 「收藏到在线平台」回调（把当前歌单/专辑收藏到所属在线账号）。
   * ⚠️ 与第一行的「收藏」**不是同一件事**：第一行收藏到本地「我的列表」，这个是收藏到在线平台。
   * 不传就不渲染 —— 只有平台支持在线收藏时才传。
   */
  onSubscribePress?: () => void
  /** 是否已收藏到在线平台（决定爱心实心 / 空心） */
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
    onBatchOperate,
    onSearchPress,
    onSubscribePress,
    isSubscribed = false,
  }: ListControlPanelProps) => {
    const theme = useTheme()
    const t = useI18n()
    /** 横屏：控制卡压成单排；竖屏：保持双排 */
    const { width: winWidth, height: winHeight } = useWindowSize()
    const isLandscape = winWidth > winHeight

    /** 计数：竖屏在第二行左端；横屏吸在单排中间（flex:1 把右端操作组顶到最右） */
    const countLabel = countText ?? (songCount > 0 ? `${songCount} 首歌曲` : '')
    const countNode = countLabel ? (
      <Text
        style={isLandscape ? [styles.countText, styles.countTextInline] : styles.countText}
        size={12}
        color={theme['c-font-label']}
        numberOfLines={1}
      >
        {countLabel}
      </Text>
    ) : (
      <View style={isLandscape ? [styles.countText, styles.countTextInline] : styles.countText} />
    )

    /** 播放全部：主色实心 */
    const playBtn = (
      <Button onPress={onPlayAll} style={[styles.playBtn, { backgroundColor: theme['c-primary'] }]}>
        <Icon name="play" color="#fff" size={15} />
        <Text style={styles.btnText} size={14} color="#fff" numberOfLines={1}>
          {playLabel ?? t('play_all')}
        </Text>
      </Button>
    )

    /** 收藏：收藏到本地「我的列表」（专辑页在平台不支持在线收藏时也走这个） */
    const collectBtn = onCollect ? (
      <Button
        onPress={onCollect}
        style={[styles.collectBtn, { backgroundColor: theme['c-button-background'] }]}
      >
        <Icon
          name={isCollected ? 'love-filled' : 'love'}
          color={isCollected ? theme['c-liked'] : theme['c-button-font']}
          size={15}
        />
        <Text
          style={styles.btnText}
          size={14}
          color={isCollected ? theme['c-liked'] : theme['c-button-font']}
          numberOfLines={1}
        >
          {collectLabel ?? t('collect')}
        </Text>
      </Button>
    ) : null

    /** 批量操作：进入多选模式 */
    const batchBtn = onBatchOperate ? (
      <Button onPress={onBatchOperate} style={styles.actionBtn}>
        <Icon name="menu" color={theme['c-font']} size={15} />
        <Text style={styles.actionText} size={13} color={theme['c-font']} numberOfLines={1}>
          批量操作
        </Text>
      </Button>
    ) : null

    /** 搜索列表中的歌曲 */
    const searchBtn = onSearchPress ? (
      <Button onPress={onSearchPress} style={styles.actionBtn}>
        <Icon name="search-2" color={theme['c-font']} size={15} />
      </Button>
    ) : null

    /**
     * 收藏到在线平台：只有页面传了回调（= 平台支持在线收藏）才渲染。
     * ⚠️ 专辑页在平台不支持在线收藏时不传这个，改走第一行的本地收藏。
     */
    const subscribeBtn = onSubscribePress ? (
      <Button onPress={onSubscribePress} style={styles.actionBtn}>
        <Icon
          name={isSubscribed ? 'love-filled' : 'love'}
          color={isSubscribed ? theme['c-liked'] : theme['c-font']}
          size={17}
        />
      </Button>
    ) : null

    /** 右端操作组：在线收藏 + 批量操作 + 搜索（竖屏在第二行右端，横屏在单排末尾） */
    const actionGroup = (
      <View style={styles.actionGroup}>
        {subscribeBtn}
        {batchBtn}
        {searchBtn}
      </View>
    )

    return (
      <View
        style={[
          styles.panel,
          { backgroundColor: theme['c-content-background'], borderColor: theme['c-border-background'] },
        ]}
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
  /** 卡片控制容器：浅底 + 细边框，浮在头部渐变之上 */
  panel: {
    width: '100%',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
  },
  /** 第一行（竖屏）/ 唯一一行（横屏）：播放全部 + 收藏 */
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
  /** 歌曲数：竖屏在第二行左端；横屏再叠加 countTextInline 变成单排中间项 */
  countText: {
    flexShrink: 1,
  },
  /** 横屏单排：歌曲数占据剩余宽度，把右端操作组顶到最右 */
  countTextInline: {
    flex: 1,
    marginLeft: 12,
    marginRight: 12,
  },
  /** 第二行（竖屏）：歌曲数 + 右端操作组分列两端 */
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
  /** 右端操作组：在线收藏 + 批量操作 + 搜索 */
  actionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  actionText: {
    marginLeft: 6,
  },
})
