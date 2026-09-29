// import { useLrcPlay } from '@/plugins/lyric'
import { useStatusText } from '@/store/player/hook'
// import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'
import usePageScale from '../usePageScale'

export default () => {
  // const { text } = useLrcPlay()
  const statusText = useStatusText()
  const { s } = usePageScale()
  // console.log('render status')

  // const status = playerStatus.isPlay ? text : playerStatus.statusText

  return (
    <Text numberOfLines={1} style={{ fontSize: s(13) }} size={13}>
      {statusText}
    </Text>
  )
}

// const styles = createStyle({
//   text: {
//     fontSize: 10,
//   },
// })
