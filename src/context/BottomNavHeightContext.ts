import { createContext, useContext } from 'react'

const BottomNavHeightContext = createContext(0)


export const useBottomNavHeight = () => useContext(BottomNavHeightContext)
