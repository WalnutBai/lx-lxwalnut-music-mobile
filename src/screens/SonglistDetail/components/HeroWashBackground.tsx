import { memo } from 'react'
import { Image, StyleSheet, View } from 'react-native'

import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { defaultHeaders } from '@/components/common/Image'

export default memo(({ pic }: { pic?: string }) => {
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

  /*
    ⚠️ 2026-11-03 修复（用户：「非自定义主题自带的图片比例异常 / 内容被截断」）：
    这里原先只认 **字符串** 的 `themeBg`（用户导入的 uri），把**预设主题内置的
    `require()` 图（number）当成"没有壁纸"** 直接跳过 —— 于是歌单/专辑/歌手详情页
    退回去用本页封面（一张方图）铺满整屏，`resizeMode="cover"` 把它按屏高放大裁切，
    看起来就是"比例异常、内容被截断"。
    预设主题的内置图同样是壁纸，必须参与优先级。
  */
  const themeBgSource =
    typeof themeBg === 'string' && themeBg
      ? themeBg
      : typeof themeBg === 'number'
        ? themeBg
        : null
  const globalCover = dynamicBgGlobal ? dynamicPic : null
  const source = globalCover || themeBgSource || customBgPicPath || pic

  return (
    <View style={[styles.root, { backgroundColor: theme['c-page-base'] }]} pointerEvents="none">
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
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  fill: {
    ...StyleSheet.absoluteFillObject,
  },
})
