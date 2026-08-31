import { useEffect, useRef, useState } from 'react'
import XiaomiWebLoginModal, { type XiaomiWebLoginModalType } from './XiaomiWebLoginModal'
import { registerXiaomiCookieRefreshHandler } from '@/core/xiaomusic/xiaomiCookieRefresh'

export default () => {
  const modalRef = useRef<XiaomiWebLoginModalType>(null)
  const pendingRefreshRef = useRef<((success: boolean) => void) | null>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    // 小爱音箱页「小米登录」按钮 → showXiaomiWebLogin 事件 → 弹出小米账号登录弹窗
    const handleShow = () => {
      if (modalRef.current) {
        modalRef.current.show()
      } else {
        // 弹窗组件尚未挂载（首次点击），先挂载再在下一帧弹出
        setVisible(true)
        requestAnimationFrame(() => {
          modalRef.current?.show()
        })
      }
    }
    global.app_event.on('showXiaomiWebLogin', handleShow)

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

    return () => {
      global.app_event.off('showXiaomiWebLogin', handleShow)
      unregister()
    }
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
