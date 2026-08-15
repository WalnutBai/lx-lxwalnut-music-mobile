import Content from './Content'
import PlayerBar from '@/components/player/PlayerBar'

export default ({ componentId }: { componentId: string }) => {
  return (
    <>
      <Content />
      <PlayerBar componentId={componentId} isHome />
    </>
  )
}
