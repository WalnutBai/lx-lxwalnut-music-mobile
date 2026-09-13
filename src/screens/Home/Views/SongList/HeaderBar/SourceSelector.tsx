import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'

import { createStyle } from '@/utils/tools'
import SourceSelector, {
  type SourceSelectorType as _SourceSelectorType,
  type SourceSelectorProps as _SourceSelectorProps,
  filterEnabledSources,
} from '@/components/SourceSelector'
import songlistState, { type Source, type InitState } from '@/store/songlist/state'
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
    // 记住当前音源，供「可选音源列表变化」时重新推入（见下面的 effect）
    const activeSourceRef = useRef<Source | null>(null)
    const sources = useMemo(
      () => filterEnabledSources(songlistState.sources, isQishuiEnabled),
      [isQishuiEnabled]
    )

    // 调试面板的「汽水音乐」开关会改变可选音源（6 项 ⇄ 5 项）。
    // ⚠️ 选择器的菜单是命令式推入的（父级调用 setSource 才会刷新），不是随状态自动重算 ——
    // 而父级只在「当前音源正好是汽水」时才会重设，因此关掉开关后菜单会残留「汽水音乐」一项。
    // 这里在 sources 变化时自己重推一次，保证菜单内容始终等于过滤后的列表。
    useEffect(() => {
      const current = activeSourceRef.current
      if (current == null) return
      const activeSource = current === 'qs' && !isQishuiEnabled ? sources[0] : current
      sourceSelectorRef.current?.setSourceList(sources, activeSource)
    }, [sources, isQishuiEnabled])

    useImperativeHandle(
      ref,
      () => ({
        setSource(source) {
          activeSourceRef.current = source
          const activeSource = source === 'qs' && !isQishuiEnabled ? sources[0] : source
          sourceSelectorRef.current?.setSourceList(sources, activeSource)
        },
      }),
      [isQishuiEnabled, sources]
    )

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
