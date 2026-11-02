import { createContext, useContext } from 'react'

const PlayerBarHeightContext = createContext(0)

export const PlayerBarHeightProvider = PlayerBarHeightContext.Provider

export const usePlayerBarHeight = () => useContext(PlayerBarHeightContext)
