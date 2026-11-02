import { useStatusText } from '@/store/player/hook'
import { createStyle } from '@/utils/tools'
import Text from '@/components/common/Text'

export default () => {
  const statusText = useStatusText()
  // console.log('render status')

  return (
    <Text style={styles.text} numberOfLines={1} size={13}>
      {statusText}
    </Text>
  )
}

const styles = createStyle({
  text: {
    textAlign: 'center',
  },
})
