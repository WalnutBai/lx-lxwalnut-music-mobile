import { forwardRef, memo, useEffect, useImperativeHandle, useState } from 'react'
import { View } from 'react-native'
import { BorderWidths } from '@/theme'
import ButtonBar, { type ActionBarProps } from './ActionBar'
import { useNavigationComponentDidAppear } from '@/navigation'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { scaleSizeW } from '@/utils/pixelRatio'
import { useTheme } from '@/store/theme/hook'
import Text, { AnimatedText } from '@/components/common/Text'
import { createStyle } from '@/utils/tools'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import { useListInfo } from './state'
import { useAnimateOnecNumber } from '@/utils/hooks/useAnimateNumber'
import { useStatusbarHeight } from '@/store/common/hook'

const IMAGE_WIDTH = scaleSizeW(70)

const CountText = memo(
  ({ count }: { count: string }) => {
    const [animFade] = useAnimateOnecNumber(0, 1, 250, false)
    const [animTranslateY] = useAnimateOnecNumber(10, 0, 250, false)
    return (
      <AnimatedText
        style={{
          ...styles.playCount,
          opacity: animFade,
          transform: [{ translateY: animTranslateY }],
        }}
        numberOfLines={1}
      >
        {count}
      </AnimatedText>
    )
  },
  (prevProps, nextProps) => {
    return true
  }
)

const Pic = ({
  componentId,
  playCount,
  imgUrl,
  isFavorites,
}: {
  componentId: string
  playCount: string
  imgUrl?: string
  isFavorites?: boolean
}) => {
  const [pic, setPic] = useState(imgUrl)
  const [animated, setAnimated] = useState(false)
  const info = useListInfo()
  useEffect(() => {
    setPic(imgUrl)
  }, [imgUrl])

  useNavigationComponentDidAppear(componentId, () => {
    setAnimated(true)
  })

  return (
    <View style={{ ...styles.listItemImg, width: IMAGE_WIDTH, height: IMAGE_WIDTH }}>
      {isFavorites ? (
        <View style={styles.favoritesPlaceholder}>
          <Icon name="love-filled" color="#FF4D6A" size={36} />
        </View>
      ) : (
        <Image
          nativeID={`${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`}
          url={pic}
          style={{ flex: 1, borderRadius: 4 }}
        />
      )}
      {playCount && animated ? <CountText count={playCount} /> : null}
    </View>
  )
}

export interface HeaderProps {
  componentId: string
  detailInfo?: DetailInfo
  actionBarProps?: Partial<ActionBarProps>
  skipStatusBarPadding?: boolean
}

export interface HeaderType {
  setInfo: (info: DetailInfo) => void
}
export interface DetailInfo {
  name: string
  desc: string
  playCount: string
  imgUrl?: string
  userId?: string | number
  total?: number
  /** 歌单发布者昵称（五平台详情接口都已在 info.author 返回，见 store/songlist/state.ts） */
  author?: string
  /** 歌单发布者头像地址，取不到时为空（此时只渲染昵称，不占头像位） */
  authorAvatar?: string
}

export default forwardRef<HeaderType, HeaderProps>(
  ({ componentId, detailInfo: detailInfoProp, actionBarProps, skipStatusBarPadding }, ref) => {
    const statusBarHeight = useStatusbarHeight()
    const theme = useTheme()
    const info = useListInfo()
    const [detailInfo, setDetailInfo] = useState<DetailInfo>({
      name: '',
      desc: '',
      playCount: '',
      imgUrl: info.img,
    })

    const resolvedInfo = detailInfoProp ?? detailInfo

    useImperativeHandle(
      ref,
      () => ({
        setInfo(info) {
          console.log('[歌单加载] Header setInfo', JSON.stringify({
            name: info.name,
            desc: info.desc,
            imgUrl: info.imgUrl,
            playCount: info.playCount,
            total: info.total,
          }))
          setDetailInfo(info)
        },
      }),
      []
    )

    return (
      <View
        style={{
          ...styles.container,
          paddingTop: skipStatusBarPadding ? 0 : statusBarHeight,
          borderBottomColor: theme['c-border-background'],
        }}
      >
        <View style={{ flexDirection: 'row', flexGrow: 0, flexShrink: 0, padding: 10 }}>
          <Pic
            componentId={componentId}
            playCount={resolvedInfo.playCount}
            imgUrl={resolvedInfo.imgUrl}
            isFavorites={info.isFavorites}
          />
          <View
            style={{ flexDirection: 'column', flexGrow: 1, flexShrink: 1, paddingLeft: 5 }}
            nativeID={NAV_SHEAR_NATIVE_IDS.songlistDetail_title}
          >
            <Text size={14} numberOfLines={1}>
              {resolvedInfo.name}
            </Text>
            <View style={{ flexGrow: 0, flexShrink: 1 }}>
              <Text size={13} color={theme['c-font-label']} numberOfLines={4}>
                {resolvedInfo.desc}
              </Text>
            </View>
          </View>
        </View>
        <ButtonBar {...actionBarProps} />
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flexDirection: 'column',
    flexWrap: 'nowrap',
    borderBottomWidth: BorderWidths.normal,
  },
  listItemImg: {
    flexGrow: 0,
    flexShrink: 0,
    overflow: 'hidden',
  },
  playCount: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: '100%',
    fontSize: 12,
    paddingLeft: 3,
    paddingRight: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    color: '#fff',
    borderBottomLeftRadius: 4,
    borderBottomRightRadius: 4,
  },
  favoritesPlaceholder: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 4,
  },
})
