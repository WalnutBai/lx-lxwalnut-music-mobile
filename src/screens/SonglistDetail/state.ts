import { type ListInfoItem } from '@/store/songlist/state'
import { createContext, useContext } from 'react'

export interface DetailInfo {
  name: string
  desc: string
  playCount: string
  imgUrl?: string
  userId?: string | number
  total?: number
  author?: string
  authorAvatar?: string
}

export const ListInfoContext = createContext<ListInfoItem>({
  id: '',
  author: '',
  name: '',
  source: 'kw',
})

export const useListInfo = () => {
  return useContext(ListInfoContext)
}
