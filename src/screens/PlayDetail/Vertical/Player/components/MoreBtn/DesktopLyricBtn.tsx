import Btn from './Btn'
import { memo } from 'react'
import { useFoliaSettings } from '../../../../folia/FoliaSettings'

export default memo(() => {
  const folia = useFoliaSettings()
  return (
    <>
      <Btn
        icon={folia.active ? 'lyric-on' : 'lyric-off'}
        onPress={folia.onPress}
        onLongPress={folia.onLongPress}
        accessibilityLabel={folia.accessibilityLabel}
      />
      {folia.panel}
    </>
  )
})
