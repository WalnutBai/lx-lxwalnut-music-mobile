import { memo, useEffect } from 'react'
import { View } from 'react-native'
import PageContent from '@/components/PageContent'
import Header from './Header'
import PlayStats from '@/screens/Home/Views/PlayStats'
import { setComponentId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { createStyle } from '@/utils/tools'

export default memo(({ componentId }: { componentId: string }) => {
  useEffect(() => {
    setComponentId(COMPONENT_IDS.PLAY_STATS, componentId)
  }, [componentId])

  return (
    <PageContent>
      <View style={styles.container}>
        <Header componentId={componentId} />
        <PlayStats />
      </View>
    </PageContent>
  )
})

const styles = createStyle({
  container: {
    flex: 1,
  },
})
