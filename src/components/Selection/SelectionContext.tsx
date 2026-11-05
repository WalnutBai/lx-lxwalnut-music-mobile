import { createContext, useContext } from 'react'
import { View } from 'react-native'
import { createStyle } from '@/utils/tools'
import { SelectionChip } from './SelectionBar'
import type { SelectionAction } from './SelectionBar'

export interface SelectionUi {
  active: boolean
  count: number
  total: number
  allSelected: boolean
  rangeEnabled: boolean
  actionsInHeader: boolean
  actions: SelectionAction[]
  onRange: () => void
  onInvert: () => void
  onToggleAll: () => void
  onExit: () => void
}

export const SelectionUiContext = createContext<SelectionUi | null>(null)

export const useSelectionUi = () => useContext(SelectionUiContext)

export const SelectionActionChips = () => {
  const ui = useSelectionUi()
  if (!ui?.active || !ui.actionsInHeader) return null
  const actions = ui.actions.filter((action) => !action.hidden)
  if (!actions.length) return null
  return (
    <View style={styles.row}>
      {actions.map((action) => (
        <SelectionChip key={action.key} text={action.label} onPress={action.onPress} />
      ))}
    </View>
  )
}

const styles = createStyle({
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 14,
    marginBottom: 4,
  },
})
