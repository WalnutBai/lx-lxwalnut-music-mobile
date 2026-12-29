import { useStatusText } from '@/store/player/hook'
import Text from '@/components/common/Text'
import usePageScale from '../usePageScale'

export default () => {
  const statusText = useStatusText()
  const { s } = usePageScale()
  // console.log('render status')

  return (
    <Text numberOfLines={1} style={{ fontSize: s(13) }} size={13}>
      {statusText}
    </Text>
  )
}

//     fontSize: 10,
//   },
// })
