import { memo } from 'react'
import { Platform, StyleSheet, TouchableOpacity, View } from 'react-native'
import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import { useTheme } from '@/store/theme/hook'
import { scaleSizeW, setSpText } from '@/utils/pixelRatio'
import { useLocalCover } from './useLocalCover'
import { VinylDisc } from './LocalCover'

export default memo(
  ({
    uri,
    path,
    name,
    subText,
    width,
    pageScale = 1,
    onPress,
  }: {
    uri?: string | null
    path?: string
    name: string
    subText?: string
    width: number
    pageScale?: number
    onPress: () => void
  }) => {
    const theme = useTheme()
    const k = pageScale
    const gap = k > 1 ? Math.floor(15 * k) : scaleSizeW(15)
    const itemWidth = width - gap
    const { pic: coverUri, refresh: refreshCover } = useLocalCover(path, uri || undefined)
    return (
      <View style={{ ...styles.listItem, width: itemWidth, margin: 10 * k }}>
        <TouchableOpacity activeOpacity={0.5} onPress={onPress}>
          <View
            style={{
              ...styles.listItemImg,
              backgroundColor: theme['c-content-background'],
              borderRadius: itemWidth / 2,
              marginBottom: 5 * k,
            }}
          >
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
          <Text
            style={[styles.title, k > 1 && { fontSize: 12 * k, marginBottom: 5 * k }]}
            numberOfLines={2}
          >
            {name}
          </Text>
          {subText ? (
            <Text
              size={k > 1 ? undefined : 10}
              style={k > 1 ? { fontSize: setSpText(10) * k } : undefined}
              color={theme['c-font-label']}
              numberOfLines={1}
            >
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
