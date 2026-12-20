import { createContext, type ReactNode } from 'react'

import { View, type StyleProp, type ViewStyle } from 'react-native'

type EnterAnimApi = {
  nextIndex: () => number
  epoch: number
}

const EnterAnimContext = createContext<EnterAnimApi | null>(null)

const noopApi: EnterAnimApi = { nextIndex: () => 0, epoch: 0 }

export const EnterAnimScope = ({ children }: { children: ReactNode; replay?: boolean }) => (
  <EnterAnimContext.Provider value={noopApi}>{children}</EnterAnimContext.Provider>
)

export const EnterAnimProvider = EnterAnimScope

export const useEnterAnimStyle = () => ({})

export const EnterBlock = ({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) => <View style={style}>{children}</View>

export const EnterAnimPage = ({ children }: { active?: boolean; children: ReactNode }) => <>{children}</>
