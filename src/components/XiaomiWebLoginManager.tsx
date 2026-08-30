import { useEffect, useRef, useState } from 'react'
import XiaomiWebLoginModal, { type XiaomiWebLoginModalType } from './XiaomiWebLoginModal'
import { registerXiaomiCookieRefreshHandler } from '@/core/xiaomusic/xiaomiCookieRefresh'

export default () => {
  const modalRef = useRef<XiaomiWebLoginModalType>(null)
  const pendingRefreshRef = useRef<((success: boolean) => void) | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const unregister = registerXiaomiCookieRefreshHandler(() => {
      if (modalRef.current) {
        return new Promise<boolean>((resolve) => {
          requestAnimationFrame(() => {
            void (modalRef.current?.refresh() ?? Promise.resolve(false)).then(resolve)
          })
        })
      }

      setVisible(true)
      return new Promise<boolean>((resolve) => {
        pendingRefreshRef.current = resolve
      })
    })
    return unregister
  }, [])

  useEffect(() => {
    if (!visible || !pendingRefreshRef.current) return
    const resolveRefresh = pendingRefreshRef.current
    pendingRefreshRef.current = null
    requestAnimationFrame(() => {
      modalRef.current?.show()
      requestAnimationFrame(() => {
        void (modalRef.current?.refresh() ?? Promise.resolve(false)).then(resolveRefresh)
      })
    })
  }, [visible])

  return visible ? <XiaomiWebLoginModal ref={modalRef} /> : null
}
