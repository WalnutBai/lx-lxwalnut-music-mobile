import { useEffect, useRef, useState } from 'react'
import VideoPlayerModal, { type VideoPlayerModalType } from './VideoPlayerModal'
import type { MvPlaybackRequest } from '@/core/mv'

export default () => {
  const modalRef = useRef<VideoPlayerModalType>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const handleShow = (request: MvPlaybackRequest | string) => {
      if (visible) {
        modalRef.current?.show(request)
      } else {
        setVisible(true)
        requestAnimationFrame(() => {
          modalRef.current?.show(request)
        })
      }
    }
    global.app_event.on('showVideoPlayer', handleShow)
    return () => {
      global.app_event.off('showVideoPlayer', handleShow)
    }
  }, [visible])

  return visible ? <VideoPlayerModal ref={modalRef} /> : null
}
