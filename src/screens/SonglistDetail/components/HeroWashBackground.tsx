import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import PageContent from '@/components/PageContent'

/**
 * 歌单 / 专辑 / 歌手详情页的整屏背景。
 *
 * ⚠️ 2026-11-12 用户要求「和首页**一模一样**」。
 * 之前这里自己写了一套取图 + 模糊 + 透明度 + 蒙版，和 `PageContent`
 * 永远差一档（内置图、暗色蒙版、页面底都不一样）。
 * 现在不再自己算：直接把 `PageContent`（首页用的就是它）铺成背景，
 * 首页怎么画，这里就怎么画，**同一份代码、同一套参数**。
 */
export default memo((_props: { pic?: string }) => (
  <View style={styles.root} pointerEvents="none">
    <PageContent>{null}</PageContent>
  </View>
))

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
})
