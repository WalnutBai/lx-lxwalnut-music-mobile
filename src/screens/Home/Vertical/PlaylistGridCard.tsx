/**
 * 竖版歌单卡（封面在上、标题在下）—— **全应用唯一实现**。
 *
 * 2026-11-03 用户要求「所有歌单抽成一套代码，只调用不复写」：
 * 首页的「推荐歌单」和榜单页的「歌单广场 / 排行榜」原本各写一套竖卡，
 * 现在统一走这里。横版行（封面在左 + ⋮ 菜单）在 `PlaylistManage.PlaylistRowItem`。
 *
 * 从 `LeaderboardPage.tsx` 原 `GridCard` 原样搬出（props 与样式都没改），
 * 只是多了 `playCount` 可选角标、封面缺省时回退为名称前两字。
 */
import { memo } from 'react'
import { TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { FONT } from '@/theme/sectionMetrics'

export default memo(
  ({
    name,
    cover,
    playCount,
    width,
    onPress,
  }: {
    name: string
    cover?: string
    /** 封面右下角的角标文案（播放量 / 歌曲数），不传就不画 */
    playCount?: string
    width: number
    onPress: () => void
  }) => {
    const theme = useTheme()
    return (
      <TouchableOpacity activeOpacity={0.78} onPress={onPress} style={{ width }}>
        <View
          style={[
            styles.cardCover,
            { width, height: width, backgroundColor: theme['c-primary-light-700-alpha-500'] },
          ]}
        >
          {cover ? (
            <Image url={cover} style={{ width: '100%', height: '100%' }} />
          ) : (
            <Text size={16} color={theme['c-primary-font-active']}>
              {name.slice(0, 2)}
            </Text>
          )}
          {playCount ? (
            <View style={styles.playCountBadge}>
              <Text size={11} color="#FFFFFF" numberOfLines={1}>
                {playCount}
              </Text>
            </View>
          ) : null}
        </View>
        <Text
          size={FONT.cardTitle}
          color={theme['c-font']}
          numberOfLines={2}
          style={styles.cardName}
        >
          {name}
        </Text>
      </TouchableOpacity>
    )
  }
)

const styles = createStyle({
  cardCover: {
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardName: {
    marginTop: 6,
  },
  playCountBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    borderRadius: 999,
    paddingHorizontal: 6,
    paddingVertical: 2,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
})
