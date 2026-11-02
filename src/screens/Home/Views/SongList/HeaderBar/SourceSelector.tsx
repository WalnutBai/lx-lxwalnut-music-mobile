import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import SourceSelector, {
  type SourceSelectorType as _SourceSelectorType,
  type SourceSelectorProps as _SourceSelectorProps,
} from '@/components/SourceSelector'
import songlistState, { type Source, type InitState } from '@/store/songlist/state'
import { filterVisibleSourcesOrAll } from '@/core/onlineVisibility'
import { useSettingValue } from '@/store/setting/hook'

type Sources = Readonly<InitState['sources']>
type SourceSelectorCommonProps = _SourceSelectorProps<Sources>
type SourceSelectorCommonType = _SourceSelectorType<Sources>

export interface SourceSelectorProps {
  onSourceChange: SourceSelectorCommonProps['onSourceChange']
  style?: ViewStyle
}

export interface SourceSelectorType {
  setSource: (source: Source) => void
}

export default forwardRef<SourceSelectorType, SourceSelectorProps>(
  ({ style, onSourceChange }, ref) => {
    const sourceSelectorRef = useRef<SourceSelectorCommonType>(null)
    const visibility = useSettingValue('online.platformVisibility')
    const sources = useMemo(
      () => filterVisibleSourcesOrAll(songlistState.sources, 'songlist'),
      [visibility]
    )
    const activeRef = useRef<Source>(sources[0])

    useImperativeHandle(
      ref,
      () => ({
        setSource(source) {
          activeRef.current = source
          sourceSelectorRef.current?.setSourceList(sources, source)
        },
      }),
      [sources]
    )

    useEffect(() => {
      const active = sources.includes(activeRef.current) ? activeRef.current : sources[0]
      activeRef.current = active
      sourceSelectorRef.current?.setSourceList(sources, active)
    }, [sources])

    return (
      <View style={StyleSheet.compose<ViewStyle>(styles.selector, style)}>
        <SourceSelector ref={sourceSelectorRef} onSourceChange={onSourceChange} center />
      </View>
    )
  }
)

const styles = createStyle({
  selector: {
    // width: 86,
  },
})
