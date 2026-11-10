import { memo } from 'react'
import { Image, StyleSheet, View } from 'react-native'

import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { defaultHeaders } from '@/components/common/Image'

/**
 * 歌单 / 专辑 / 歌手详情页的整屏背景。
 *
 * ⚠️ 2026-11-06 用户要求：**不再用歌单/专辑/歌手的封面当背景**，
 * 这三个页面必须和主题统一 —— 主题是什么背景，这里就是什么背景。
 * 所以最后一档「封面」已经删掉，只保留：
 *   动态背景应用到全局 → 自定义背景图 → 主题壁纸 → 没有图就纯主题底色。
 */
export default memo((_props: { pic?: string }) => {
  const theme = useTheme()
  const { width, height } = useWindowSize()
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const dynamicPic = useBgPic()
  const picOpacity = theme['bg-opacity']
  const blur = theme['bg-blur']

  const isLandscape = width > height
  const themePortraitBg = theme['bg-image']
  const themeLandscapeBg = theme['bg-image-landscape']
  const themeBg = isLandscape
    ? themeLandscapeBg || themePortraitBg
    : themePortraitBg || themeLandscapeBg

  const themeBgSource =
    typeof themeBg === 'string' && themeBg
      ? themeBg
      : typeof themeBg === 'number'
        ? themeBg
        : null
  const globalCover = dynamicBgGlobal ? dynamicPic : null
  const source = globalCover || customBgPicPath || themeBgSource

  return (
    <View
      style={[styles.root, { backgroundColor: theme['c-page-base'] }]}
      pointerEvents="none"
    >
      {source ? (
        <Image
          source={typeof source === 'string' ? { uri: source, headers: defaultHeaders } : source}
          style={[styles.fill, { opacity: picOpacity / 100 }]}
          resizeMode="cover"
          blurRadius={blur}
          fadeDuration={0}
        />
      ) : null}
    </View>
  )
})

const styles = StyleSheet.create({
  root: {
    // 向外多铺 2px：超宽屏（如 2460×1080）上 absoluteFill 会被舍入掉最外侧 1px，
    // 露出底色形成一条白色竖线（2026-11-08）
    position: 'absolute',
    left: -2,
    top: -2,
    right: -2,
    bottom: -2,
    overflow: 'hidden',
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
})
