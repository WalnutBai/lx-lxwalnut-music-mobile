import { useEffect, useRef, useState } from 'react'
import QQLoginChoiceModal, { type QQLoginChoiceModalType } from './QQLoginChoiceModal'
export default () => {
  const modalRef = useRef<QQLoginChoiceModalType>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const show = () => {
      if (!visible) {
        setVisible(true)
        requestAnimationFrame(() => modalRef.current?.show())
      } else modalRef.current?.show()
    }
    global.app_event.on('showTxLoginChoice', show)
    return () => global.app_event.off('showTxLoginChoice', show)
  }, [visible])
  return visible ? <QQLoginChoiceModal ref={modalRef} /> : null
}
