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
  host: { ...StyleSheet.absoluteFillObject, zIndex: 9999, elevation: 9999 },
})
