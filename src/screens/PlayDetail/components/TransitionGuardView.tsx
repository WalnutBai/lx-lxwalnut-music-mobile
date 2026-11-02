import { memo, useEffect, useState } from 'react'
import { View, type ViewProps } from 'react-native'


const GUARD_MS = 500

export default memo((props: ViewProps) => {
  const [guarded, setGuarded] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => setGuarded(false), GUARD_MS)
    return () => clearTimeout(timer)
  }, [])

  return <View {...props} pointerEvents={guarded ? 'none' : (props.pointerEvents ?? 'auto')} />
})
