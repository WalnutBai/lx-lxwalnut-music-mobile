// 网格封面卡片 —— 完全复用歌单页面 Songlist/ListItem 的封面卡片样式：
// 封面正方形 itemWidth×itemWidth，样式为「圆形光碟」：有封面圆形裁切、无封面黑胶唱片占位，底部阴影，标题 fontSize 12
import { memo } from 'react'
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW } from '@/utils/pixelRatio'
import { useLocalCover } from './useLocalCover'
import { VinylDisc } from './LocalCover'

const gap = scaleSizeW(15)

export default memo(
  ({
    uri,
    path,
    name,
    subText,
    width,
    onPress,
  }: {
    uri?: string | null
    /** 代表歌曲路径（封面实时抽取兜底用，与播放器一致） */
    path?: string
    name: string
    subText?: string
    width: number
    onPress: () => void
  }) => {
    const theme = useTheme()
    const itemWidth = width - gap
    // 封面读取策略与播放器一致：优先存储 picUrl，为空或加载失败实时 readPic 抽取
    const { pic: coverUri, refresh: refreshCover } = useLocalCover(path, uri || undefined)
    return (
      <View style={{ ...styles.listItem, width: itemWidth }}>
        <TouchableOpacity activeOpacity={0.5} onPress={onPress}>
          <View style={{ ...styles.listItemImg, backgroundColor: theme['c-content-background'], borderRadius: itemWidth / 2 }}>
            {/* 圆形光碟：无封面显示黑胶唱片占位，有封面圆形裁切 */}
            {!coverUri ? (
              <VinylDisc size={itemWidth} />
            ) : (
              <Image
                url={coverUri}
                style={{ width: itemWidth, height: itemWidth, borderRadius: itemWidth / 2 }}
                cache={false}
                onError={refreshCover}
              />
            )}
          </View>
          <Text style={styles.title} numberOfLines={2}>
            {name}
          </Text>
          {subText ? (
            <Text size={10} color={theme['c-font-label']} numberOfLines={1}>
              {subText}
            </Text>
          ) : null}
        </TouchableOpacity>
      </View>
    )
  }
)

const styles = StyleSheet.create({
  listItem: {
    margin: 10,
  },
  listItemImg: {
    borderRadius: 4,
    marginBottom: 5,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: {
          width: 0,
          height: 1,
        },
        shadowOpacity: 0.2,
        shadowRadius: 1.41,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  title: {
    fontSize: 12,
    marginBottom: 5,
  },
})
