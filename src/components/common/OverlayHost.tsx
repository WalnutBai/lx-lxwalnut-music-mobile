import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'

interface OverlayHostApi {
  mount: (key: string, node: ReactNode) => void
  unmount: (key: string) => void
}

const OverlayHostContext = createContext<OverlayHostApi | null>(null)

export const useOverlayHost = () => useContext(OverlayHostContext)

/**
 * Full-screen host for in-page overlays.
 *
 * Slide-up sheets and their tap-outside catcher have to be laid out against the
 * whole window. When a sheet is mounted inside a small box (play detail header,
 * action row) an `absoluteFill` overlay is anchored to that box: the panel ends
 * up above the viewport and paints under later siblings. Panels register here
 * instead, so they always render at the top of the page.
 */
export const OverlayHostProvider = ({ children }: { children: ReactNode }) => {
  const nodesRef = useRef<Map<string, ReactNode>>(new Map())
  const [, bumpVersion] = useState(0)

  const apiRef = useRef<OverlayHostApi | null>(null)
  if (apiRef.current == null) {
    apiRef.current = {
      mount(key, node) {
        if (nodesRef.current.get(key) === node) return
        nodesRef.current.set(key, node)
        bumpVersion((version) => version + 1)
      },
      unmount(key) {
        if (!nodesRef.current.delete(key)) return
        bumpVersion((version) => version + 1)
      },
    }
  }

  const entries = Array.from(nodesRef.current)

  return (
    <OverlayHostContext.Provider value={apiRef.current}>
      {children}
      <View pointerEvents="box-none" style={styles.host}>
        {entries.map(([key, node]) => (
          <View key={key} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
            {node}
          </View>
        ))}
      </View>
    </OverlayHostContext.Provider>
  )
}

let nextOverlayKey = 0
export const createOverlayKey = () => `overlay-${++nextOverlayKey}`

const styles = StyleSheet.create({
  /*
    层级必须高于**页面内的一切**（2026-11-05）：迷你播放器、底栏、悬浮按钮都在 50~90 之间。
    宿主挂到 screen 根部后，用 9999 保证底部面板永远在最上面。
  */
  host: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999 },
})
