// import { createStyle } from '@/utils/tools'
import { useImperativeHandle, forwardRef, useState, useMemo, useEffect } from 'react'
import { Modal, TouchableWithoutFeedback, View, type ModalProps as _ModalProps } from 'react-native'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { setSystemBarsVisibility } from '@/utils/nativeModules/utils'
// import { useWindowSize } from '@/utils/hooks'

// const styles = createStyle({
//   container: {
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
    // const { window: windowSize } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()
    const hideNavigationBar = useSettingValue('common.hideNavigationBar')
    const hideStatusBar = useSettingValue('common.hideStatusBar')
    const handleRequestClose = () => {
      if (keyHide) {
        setVisible(false)
        onHide()
      }
    }
    const handleBgClose = () => {
      if (bgHide) {
        setVisible(false)
        onHide()
      }
    }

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
        statusBarTranslucent={true}
        /*
          ⚠️ 2026-11-02 用户：「底部还是截断的」。
          RN Modal 默认**不覆盖系统导航条区域**，于是"贴底"的元素（菜单、面板、FAB 弹层）
          实际停在导航条上方，屏幕最下面留一条露出底下的页面；同时靠近底部的浮层会被切。
          加上 `navigationBarTranslucent` 让 Modal 铺满到屏幕最底。
        */
        navigationBarTranslucent={true}
        visible={visible}
        onRequestClose={handleRequestClose}
        {...props}
      >
        <View style={{ flex: 1, paddingTop: statusBarPadding ? statusBarHeight : 0, backgroundColor: bgColor }}>
          <TouchableWithoutFeedback onPress={handleBgClose} style={{ flex: 1 }}>
            <View style={{ flex: 1 }} />
          </TouchableWithoutFeedback>
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
             {memoChildren}
           </View>
        </View>
      </Modal>
    )
  }
)
