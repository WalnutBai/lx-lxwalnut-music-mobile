import { memo } from 'react'
import { StyleSheet, View } from 'react-native'

import PageContent from '@/components/PageContent'

export default memo((_props: { pic?: string }) => (
  <View style={styles.root} pointerEvents="none">
    <PageContent>{null}</PageContent>
  </View>
))

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    left: -2,
    top: -2,
    right: -2,
    bottom: -2,
    overflow: 'hidden',
  },
})
