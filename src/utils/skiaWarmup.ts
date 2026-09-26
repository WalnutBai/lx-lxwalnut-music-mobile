import { Skia, TileMode } from '@shopify/react-native-skia'

// Skia 的首次绘制成本发生在原生侧：GPU 上下文建立、着色器编译，JS 线程
// 采样器不可见，每个进程只发生一次。首次进入播放详情页（歌词页的 Skia
// 画布、真高斯模糊层）会一次性付出这些成本，表现为掉帧。这里在应用启动
// 后的空闲时刻用微型离屏画布把常见管线提前预热：填充、圆角裁剪、模糊滤镜。
let warmed = false

export const warmupSkia = () => {
  if (warmed) return
  warmed = true
  try {
    const surface = Skia.Surface.MakeOffscreen(8, 8)
    if (!surface) return
    const canvas = surface.getCanvas()
    const paint = Skia.Paint()
    paint.setColor(Skia.Color('#000000'))
    canvas.drawRect(Skia.XYWHRect(0, 0, 8, 8), paint)
    paint.setImageFilter(Skia.ImageFilter.MakeBlur(2, 2, TileMode.Decal, null))
    canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(1, 1, 6, 6), 2, 2), paint)
    surface.flush()
    surface.dispose()
  } catch {
    // 预热失败不影响任何功能
  }
}
