import { forwardRef, useImperativeHandle, useMemo, useRef } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import SourceSelector, {
  type SourceSelectorType as _SourceSelectorType,
  type SourceSelectorProps as _SourceSelectorProps,
  filterEnabledSources,
} from '@/components/SourceSelector'
import leaderboardState, { type Source, type InitState } from '@/store/leaderboard/state'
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
    const isQishuiEnabled = useSettingValue('debug.enableQishui')
    // 调试面板关闭「汽水音乐」后，排行榜的平台列表也要一并隐藏（与搜索、歌单页保持一致）
    const sources = useMemo(
      () => filterEnabledSources(leaderboardState.sources, isQishuiEnabled),
      [isQishuiEnabled]
    )

    useImperativeHandle(
      ref,
      () => ({
        setSource(source) {
          sourceSelectorRef.current?.setSourceList(sources, source)
        },
      }),
      [sources]
    )

    return (
      <View style={StyleSheet.compose<ViewStyle, ViewStyle, ViewStyle>(styles.selector, style)}>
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
