declare module 'upng-js' {
  export interface UPNGFrame {
    rect: { x: number; y: number; width: number; height: number }
    data: unknown
    delay: number
    dispose: number
    blend: number
  }
  export interface UPNGImage {
    width: number
    height: number
    depth: number
    ctype: number
    frames: UPNGFrame[]
    tabs: Record<string, unknown>
  }
  export function decode(buff: ArrayBuffer | Uint8Array): UPNGImage
  export function toRGBA8(img: UPNGImage): ArrayBuffer[]
}
