import type { ListDetailInfo, ListInfoItem } from '@/store/songlist/state'
import type { DetailInfo } from './state'

export const projectPlaylistDetail = (
  directory: ListInfoItem,
  detail?: ListDetailInfo['info'],
  total?: number
): DetailInfo => ({
  name: detail?.name || directory.name,
  desc: detail?.desc ?? directory.desc ?? '',
  playCount: detail?.play_count ?? directory.play_count ?? '',
  imgUrl: total === 0 && detail?.img === '' ? '' : detail?.img || directory.img || '',
  userId: detail?.userId ?? directory.userId,
  total: total ?? (Number(directory.total) || 0),
  author: detail?.author || directory.author || '',
  authorAvatar: detail?.authorAvatar || directory.authorAvatar || '',
})
