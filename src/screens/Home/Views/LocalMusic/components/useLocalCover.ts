// 本地封面读取 hook —— 与播放器 core/music/local.ts getPicUrl(local) 完全一致的策略：
// 1) 优先用已存储的 picUrl（扫描时生成）
// 2) 为空时，实时 readPic(path) 抽取内嵌封面（与播放器播放时行为一致）
// 3) 已存储 picUrl 加载失败（onError）时，同样回退到 readPic(path) 实时抽取
// 这样列表/网格封面与播放器保持同一数据源，避免「扫描时存死、local-media-covers 缓存被清后变空白」的问题。
import { useCallback, useEffect, useRef, useState } from 'react'
import { readPic } from '@/utils/localMediaMetadata'

export const useLocalCover = (
  path: string | undefined,
  storedPicUrl: string | undefined
) => {
  const [pic, setPic] = useState(storedPicUrl ?? '')
  const triedFresh = useRef(false)

  // 像播放器一样，实时从音频文件抽取内嵌封面兜底
  const refresh = useCallback(() => {
    if (!path || triedFresh.current) return
    triedFresh.current = true
    readPic(path)
      .then((p) => {
        if (p) setPic(p)
      })
      .catch(() => {})
  }, [path])

  // 存储封面为空 → 挂载即实时抽取一次
  useEffect(() => {
    if (!storedPicUrl && path) refresh()
  }, [storedPicUrl, path, refresh])

  return { pic, refresh }
}
