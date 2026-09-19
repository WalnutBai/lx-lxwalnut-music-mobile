import { useEffect } from 'react'
import Content from './Content'

export default ({ componentId }: { componentId: string }) => {
  useEffect(() => {
    return () => {}
  }, [])

  return <Content />
}
