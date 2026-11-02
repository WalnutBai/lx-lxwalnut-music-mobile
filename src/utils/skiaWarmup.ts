import { Skia, TileMode } from '@shopify/react-native-skia'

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
  }
}
