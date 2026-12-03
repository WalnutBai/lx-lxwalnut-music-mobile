import Btn from './Btn'
import { memo } from 'react'
import { useFoliaSettings } from '../../../../folia/FoliaSettings'

export default memo(() => {
  const folia = useFoliaSettings()
  return (
    <>
      <Btn icon="lyric-on" onPress={folia.open} accessibilityLabel="Folia 设置" />
      {folia.panel}
    </>
  )
})
