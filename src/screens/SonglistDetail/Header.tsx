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

// 播放次数「从底部向上弹出」动画。
// 原项目实现，2026-09-16 恢复：此前 index.tsx 内联 ListHeader 里被替换成了静态 Text。
export const CountText = memo(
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

// 歌单封面。
// 导出以便 index.tsx 的 ListHeader 复用，避免维护两套封面实现。
//
// ⚠️ 关于 animated（2026-09-16 修正）：
// 原项目靠 RNN「push 新 screen」的共享元素转场，要求目标侧封面在转场开始时是空图，
// 因此用 componentDidAppear 事件把 animated 置位后才渲染真图。
// 但本项目的歌单详情是「同一 Home 页内用 selectedList 状态切换」渲染的（无 screen 跳转），
// componentDidAppear 永远不会触发 → animated 恒 false。
// 所以这里改为**由外部显式控制** animated，两种架构都能正确工作：
//   - 内联切换场景（当前）：外部在入场动画开始时传 false、结束时传 true；
//   - 若将来改回 RNN push：外部传 componentDidAppear 的结果即可。
export const Pic = ({
  componentId,
  playCount,
  imgUrl,
  isFavorites,
  animated: animatedProp,
}: {
  componentId?: string
  playCount: string
  imgUrl?: string
  isFavorites?: boolean
  /** 封面是否已就绪（可渲染真图）。缺省时视为已就绪，保证非转场场景封面正常显示。 */
  animated?: boolean
}) => {
  const info = useListInfo()
  const [animatedState, setAnimatedState] = useState(false)
  const animated = animatedProp ?? animatedState

  // 与底部播放器同数据源：转场/入场动画完成前保持空图，动画结束后再渲染真图。
  const [pic, setPic] = useState(animated ? imgUrl : undefined)
  useEffect(() => {
    if (animated) setPic(imgUrl)
  }, [imgUrl, animated])

  // 兼容 RNN 转场场景：未显式传 animated 时，用 componentDidAppear 驱动。
  // （内联切换场景下该事件不触发，由外部 animatedProp 接管）
  useEffect(() => {
    if (animatedProp != null) return
    if (!componentId) setAnimatedState(true)
  }, [componentId, animatedProp])

  useNavigationComponentDidAppear(componentId ?? '', () => {
    if (animatedProp != null) return
    setAnimatedState(true)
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
