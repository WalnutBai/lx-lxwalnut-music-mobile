import { useImperativeHandle, forwardRef, useState, useMemo, useEffect } from 'react'
import { Modal, TouchableWithoutFeedback, View, type ModalProps as _ModalProps } from 'react-native'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'

//     flex: 1,
//   },
//   // mask: {
//   //   position: 'absolute',
//   //   top: 0,
//   //   left: 0,
//   //   bottom: 0,
//   //   right: 0,
//   //   // width: '100%',
//   //   // height: '100%',
//   // },
// })

export interface ModalProps extends Omit<_ModalProps, 'visible'> {
  onHide?: () => void
  onRequestHide?: () => void
  keyHide?: boolean
  bgHide?: boolean
  bgColor?: string
  statusBarPadding?: boolean
}

export interface ModalType {
  setVisible: (visible: boolean) => void
}

export default forwardRef<ModalType, ModalProps>(
  (
    {
      onHide = () => {},
      onRequestHide,
      keyHide = true,
      bgHide = true,
      bgColor = 'rgba(0,0,0,0)',
      statusBarPadding = true,
      children,
      ...props
    }: ModalProps,
    ref
  ) => {
    const [visible, setVisible] = useState(false)
    const statusBarHeight = useStatusbarHeight()
    const hideNavigationBar = useSettingValue('common.hideNavigationBar')
    const immersiveFullscreen = useSettingValue('common.immersiveFullscreen') ?? true
    const hideStatusBar = useSettingValue('common.hideStatusBar')
    const requestHide = () => {
      if (onRequestHide) onRequestHide()
      else {
        setVisible(false)
        onHide()
      }
    }
    const handleRequestClose = () => { if (keyHide) requestHide() }
    const handleBgClose = () => { if (bgHide) requestHide() }

    useImperativeHandle(ref, () => ({
      setVisible(_visible) {
        if (visible == _visible) return
        setVisible(_visible)
        if (!_visible) onHide()
      },
    }))

    const memoChildren = useMemo(() => children, [children])

    useEffect(() => {
      if (visible) {
        requestAnimationFrame(() => {
          setSystemBarsVisibility(hideNavigationBar, hideStatusBar)
        })
      }
    }, [visible, hideNavigationBar, hideStatusBar])

    return (
      <Modal
        animationType="fade"
        transparent={true}
        hardwareAccelerated={true}
        statusBarTranslucent={immersiveFullscreen}
        navigationBarTranslucent={immersiveFullscreen}
        visible={visible}
        onRequestClose={handleRequestClose}
        {...props}
      >
        <View
          style={{
            flex: 1,
            paddingTop: statusBarPadding ? statusBarHeight : 0,
            backgroundColor: bgColor,
          }}
        >
          <TouchableWithoutFeedback onPress={handleBgClose} style={{ flex: 1 }}>
            <View style={{ flex: 1 }} />
          </TouchableWithoutFeedback>
          <View pointerEvents={onRequestHide ? 'box-none' : undefined} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
            {memoChildren}
          </View>
        </View>
      </Modal>
    )
  }
)
