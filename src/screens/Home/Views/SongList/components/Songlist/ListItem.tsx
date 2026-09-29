import { memo } from 'react'
import { View, Platform, TouchableOpacity } from 'react-native'
import { createStyle } from '@/utils/tools'
import { type ListInfoItem } from '@/store/songlist/state'
import Text from '@/components/common/Text'
import { scaleSizeW } from '@/utils/pixelRatio'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { useTheme } from '@/store/theme/hook'
import Image from '@/components/common/Image'

export default memo(
  ({
    item,
    index,
    width,
    pageScale = 1,
    showSource,
    onPress,
  }: {
    item: ListInfoItem
    index: number
    showSource: boolean
    width: number
    /** 整页等比系数（getPageScale 结果）。k=1（手机）时全部数值与原版一致 */
    pageScale?: number
    onPress: (item: ListInfoItem, index: number) => void
  }) => {
    const theme = useTheme()
    // 取整：gap 是随字体缩放的模块常量（可能是小数），不取整会让图片高度/行高变成小数，
    // 内容总高在 ±1px 之间反复抖动，虚拟列表就会不停地重新测量与重排。
    // k>1（车机/投屏）时 gap 改走整页系数，与卡片其余内部尺寸同比例
    const gap = pageScale > 1 ? Math.floor(15 * pageScale) : scaleSizeW(15)
    const itemWidth = Math.floor(width - gap)
    const handlePress = () => {
      onPress(item, index)
    }
    return item.source ? (
      <View style={{ ...styles.listItem, width: itemWidth, margin: 10 * pageScale }}>
        <View
          style={{
            ...styles.listItemImg,
            backgroundColor: theme['c-content-background'],
            borderRadius: 14 * pageScale,
          }}
        >
          <TouchableOpacity activeOpacity={0.5} onPress={handlePress}>
            <Image
              url={item.img}
              nativeID={`${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_from_${item.id}`}
              style={{
                width: itemWidth,
                height: itemWidth,
                borderRadius: 14 * pageScale,
              }}
            />
            {showSource ? (
              <Text
                style={[
                  styles.sourceLabel,
                  pageScale > 1 && { fontSize: Math.round(9 * pageScale) },
                ]}
                size={pageScale > 1 ? undefined : 9}
                color="#fff"
              >
                {item.source}
              </Text>
            ) : null}
          </TouchableOpacity>
        </View>
        <TouchableOpacity activeOpacity={0.5} onPress={handlePress}>
          <Text
            style={[styles.listItemTitle, { fontSize: 12 * pageScale }]}
            numberOfLines={2}
          >
            {item.name}
          </Text>
        </TouchableOpacity>
        {/* <Text>{JSON.stringify(item)}</Text> */}
      </View>
    ) : (
      <View style={{ ...styles.listItem, width: itemWidth, margin: 10 * pageScale }} />
    )
  }
)

const styles = createStyle({
  listItem: {
    // width: 90,
    margin: 10,
  },
  listItemImg: {
    // backgroundColor: '#eee',
    borderRadius: 14,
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
  sourceLabel: {
    paddingLeft: 4,
    paddingBottom: 2,
    paddingRight: 4,
    position: 'absolute',
    top: 0,
    right: 0,
    borderBottomLeftRadius: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  listItemTitle: {
    fontSize: 12,
    // overflow: 'hidden',
    marginBottom: 5,
  },
})
