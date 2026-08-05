// 通用本地封面组件（列表行用）—— 与播放器一致的实时抽取兜底策略
// 样式为「圆形光碟」：有封面时圆形裁切，无封面时绘制黑胶唱片（深色圆盘 + 唱片纹 + 中心孔）
import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import Image from '@/components/common/Image'
import { useLocalCover } from './useLocalCover'

/** 黑胶唱片占位（无封面时显示）：深色圆盘 + 唱片纹同心圆 + 高光 + 中心标签孔 */
export const VinylDisc = memo(({ size }: { size: number }) => (
  <View
    style={{
      width: size,
      height: size,
      borderRadius: size / 2,
      backgroundColor: '#1d1d1f',
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    }}
  >
    {/* 唱片纹（同心圆） */}
    <View
      style={{
        position: 'absolute',
        width: size * 0.86,
        height: size * 0.86,
        borderRadius: size * 0.43,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.07)',
      }}
    />
    <View
      style={{
        position: 'absolute',
        width: size * 0.66,
        height: size * 0.66,
        borderRadius: size * 0.33,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.05)',
      }}
    />
    <View
      style={{
        position: 'absolute',
        width: size * 0.46,
        height: size * 0.46,
        borderRadius: size * 0.23,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.05)',
      }}
    />
    {/* 斜向高光 */}
    <View
      style={{
        position: 'absolute',
        top: size * 0.14,
        left: size * 0.16,
        width: size * 0.34,
        height: size * 0.2,
        borderRadius: size * 0.1,
        backgroundColor: 'rgba(255,255,255,0.05)',
        transform: [{ rotate: '-30deg' }],
      }}
    />
    {/* 中心标签 + 孔 */}
    <View
      style={{
        width: size * 0.3,
        height: size * 0.3,
        borderRadius: size * 0.15,
        backgroundColor: '#2a2a2e',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View
        style={{
          width: size * 0.1,
          height: size * 0.1,
          borderRadius: size * 0.05,
          backgroundColor: '#111',
        }}
      />
    </View>
  </View>
))

export default memo(
  ({ uri, path, size = 52 }: { uri?: string | null; path?: string; size?: number }) => {
    const { pic, refresh } = useLocalCover(path, uri || undefined)
    // 无封面：显示黑胶唱片占位；有封面：圆形裁切
    if (!pic) return <VinylDisc size={size} />
    return (
      <Image
        url={pic}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        cache={false}
        onError={refresh}
      />
    )
  }
)
