import React, { useImperativeHandle, forwardRef, useMemo, useRef, useState, type Ref } from 'react'
import { View, Animated, TouchableHighlight } from 'react-native'
import { useWindowSize } from '@/utils/hooks'

import Modal, { type ModalType } from './Modal'
import AnimatedSlideUpPanel, { type AnimatedSlideUpPanelType } from './AnimatedSlideUpPanel'
import MusicActionSheet from './MusicActionSheet'

import { createStyle } from '@/utils/tools'
import { useTheme } from '@/store/theme/hook'
import Text from './Text'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'

const menuItemHeight = scaleSizeH(40)
const menuItemWidth = scaleSizeW(100)

export interface Position {
  w: number
  h: number
  x: number
  y: number
  menuWidth?: number
  menuHeight?: number
}
interface MenuSize {
  width?: number
  height?: number
}
export type Menus = Readonly<
  Array<{ action: string; label: string | React.ReactNode; disabled?: boolean }>
>

const styles = createStyle({
  mask: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    opacity: 0,
    backgroundColor: 'black',
  },
  menu: {
    position: 'absolute',
    // borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'lightgray',
    borderRadius: 10,
    overflow: 'hidden',
  },
  menuItem: {
    paddingLeft: 10,
    paddingRight: 10,
    // height: menuItemHeight,
    // width: menuItemWidth,
    // alignItems: 'center',
    justifyContent: 'center',
    // backgroundColor: '#ccc',
  },
  // menuText: {
  //   // textAlign: 'center',
  //   fontSize: 14,
  // },
})

interface Props<M extends Menus = Menus> {
  menus: Readonly<M>
  onPress?: (menu: M[number]) => void
  buttonPosition: Position
  menuSize: MenuSize
  onHide: () => void
  width?: number
  height?: number
  fontSize?: number
  center?: boolean
  activeId?: M[number]['action'] | null
}

const Menu = ({
  buttonPosition,
  menuSize,
  menus,
  width,
  height,
  onPress = () => {},
  onHide,
  activeId,
  fontSize = 15,
  center = false,
}: Props) => {
  const theme = useTheme()
  const windowSize = useWindowSize()

  const menuItemStyle = useMemo(() => {
    return {
      width: width ?? menuSize.width ?? menuItemWidth,
      height: height ?? menuSize.height ?? menuItemHeight,
    }
  }, [menuSize, width, height])

  const menuStyle = useMemo(() => {
    if (!buttonPosition || buttonPosition.y === undefined) {
      return { height: 0, width: 0, top: 0 }
    }

    let menuHeight = menus.length * menuItemStyle.height
    const topHeight = buttonPosition.y - 20
    const bottomHeight = windowSize.height - buttonPosition.y - buttonPosition.h - 20
    if (menuHeight > topHeight && menuHeight > bottomHeight)
      menuHeight = Math.max(48, Math.max(topHeight, bottomHeight))
    
    menuHeight = Math.min(menuHeight, windowSize.height - 16)

    const menuWidth = menuItemStyle.width
    const bottomSpace = windowSize.height - buttonPosition.y - buttonPosition.h - 20
    const rightSpace = windowSize.width - buttonPosition.x - menuWidth
    const showInBottom = bottomSpace >= menuHeight
    const showInRight = rightSpace >= 0
    const maxTop = Math.max(8, windowSize.height - menuHeight - 8)
    const frameStyle: {
      height: number
      width: number
      top: number
      left?: number
      right?: number
    } = {
      height: menuHeight,
      top: Math.min(
        Math.max(
          showInBottom ? buttonPosition.y + buttonPosition.h : buttonPosition.y - menuHeight,
          8
        ),
        maxTop
      ),
      width: menuWidth,
    }
    if (showInRight) {
      frameStyle.left = buttonPosition.x
    } else {
      frameStyle.right = windowSize.width - buttonPosition.x - buttonPosition.w
    }
    return frameStyle
  }, [menus.length, menuItemStyle, buttonPosition, windowSize])

  const menuPress = (menu: Menus[number]) => {
    onPress(menu)
    onHide()
  }

  return (
    <View
      style={{ ...styles.menu, ...menuStyle, backgroundColor: theme['c-popup-background'] }}
      onStartShouldSetResponder={() => true}
    >
      <Animated.ScrollView keyboardShouldPersistTaps={'always'}>
        {menus.map((menu, index) =>
          menu.disabled ? (
            <View
              key={menu.action}
              style={{
                ...styles.menuItem,
                width: menuItemStyle.width,
                height: menuItemStyle.height,
                opacity: 0.4,
              }}
            >
              {typeof menu.label === 'string' ? (
                <Text
                  style={{ textAlign: center ? 'center' : 'left' }}
                  size={fontSize}
                  numberOfLines={1}
                >
                  {menu.label}
                </Text>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: center ? 'center' : 'flex-start',
                  }}
                >
                  {menu.label}
                </View>
              )}
            </View>
          ) : menu.action == activeId ? (
            <View
              key={menu.action}
              style={{
                ...styles.menuItem,
                width: menuItemStyle.width,
                height: menuItemStyle.height,
              }}
            >
              {typeof menu.label === 'string' ? (
                <Text
                  style={{ textAlign: center ? 'center' : 'left' }}
                  color={theme['c-primary-font-active']}
                  size={fontSize}
                  numberOfLines={1}
                >
                  {menu.label}
                </Text>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: center ? 'center' : 'flex-start',
                  }}
                >
                  {menu.label}
                </View>
              )}
            </View>
          ) : (
            <TouchableHighlight
              key={menu.action}
              style={{
                ...styles.menuItem,
                width: menuItemStyle.width,
                height: menuItemStyle.height,
              }}
              underlayColor={theme['c-primary-background-active']}
              onPress={() => {
                menuPress(menu)
              }}
            >
              {typeof menu.label === 'string' ? (
                <Text
                  style={{ textAlign: center ? 'center' : 'left' }}
                  size={fontSize}
                  numberOfLines={1}
                >
                  {menu.label}
                </Text>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: center ? 'center' : 'flex-start',
                  }}
                >
                  {menu.label}
                </View>
              )}
            </TouchableHighlight>
          )
        )}
      </Animated.ScrollView>
    </View>
  )
}

export interface MenuProps<M extends Menus = Menus> {
  menus: M
  onPress: (menu: M[number]) => void
  onHide?: () => void
  width?: number
  height?: number
  fontSize?: number
  center?: boolean
  activeId?: M[number]['action'] | null
  presentation?: 'popover' | 'sheet'
  musicInfo?: {
    name: string
    singer?: string
    meta?: { picUrl?: string; albumName?: string }
  } | null
  actionSheetInfo?: { title: string; subtitle?: string; image?: string } | null
}

export interface MenuType {
  show: (position: Position, menuSize?: MenuSize) => void
  hide: () => void
}

const Component = <M extends Menus>(
  {
    menus,
    width,
    height,
    activeId,
    onHide,
    onPress,
    fontSize,
    center,
    presentation = 'popover',
    musicInfo,
    actionSheetInfo,
  }: MenuProps<M>,
  ref: Ref<MenuType>
) => {
  const modalRef = useRef<ModalType>(null)
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const [position, setPosition] = useState<Position>({ w: 0, h: 0, x: 0, y: 0 })
  const [menuSize, setMenuSize] = useState<MenuSize>({})
  const windowSize = useWindowSize()
  const isLandscape = windowSize.width > windowSize.height
  const maxSheetHeight = Math.floor(windowSize.height * 0.88)
  const menuRows = Math.ceil(menus.length / (isLandscape ? 2 : 1))
  const calculatedSheetHeight = 22 + 84 + 36 + menuRows * 52

  const hide = () => {
    if (presentation === 'sheet') sheetRef.current?.setVisible(false)
    else modalRef.current?.setVisible(false)
  }

  useImperativeHandle(ref, () => ({
    show(newPosition, nextMenuSize) {
      setPosition(newPosition)
      if (nextMenuSize) setMenuSize(nextMenuSize)
      requestAnimationFrame(() => {
        if (presentation === 'sheet') sheetRef.current?.setVisible(true)
        else modalRef.current?.setVisible(true)
      })
    },
    hide,
  }))

  if (presentation === 'sheet') {
    return (
      <AnimatedSlideUpPanel
        ref={sheetRef}
        onHide={onHide}
        height={Math.min(calculatedSheetHeight, maxSheetHeight)}
        /*
          `inline` 必须保留（2026-11-05 用户要求：面板要**完全盖住底部小白条**）。
          它之所以以前会被播放器挡住，是因为覆盖层宿主没挂到根上（`zIndex` 只有 200）。
          现在 `WrappedComponent` 给每个 screen 都包了 `OverlayHostProvider`
          （宿主 `zIndex 9999`），`inline` 面板会 portal 到根级容器：
          既盖住导航条，也不会被播放器遮挡 —— 与播放器里的操作菜单同一套层级。
        */
        inline
        showBackdrop={false}
      >
        <MusicActionSheet
          menus={menus}
          musicInfo={musicInfo}
          info={actionSheetInfo}
          maxHeight={maxSheetHeight}
          onPress={onPress}
          onHide={hide}
        />
      </AnimatedSlideUpPanel>
    )
  }

  return (
    <Modal onHide={onHide} ref={modalRef}>
      <Menu
        menus={menus}
        width={width}
        height={height}
        activeId={activeId}
        buttonPosition={position}
        menuSize={menuSize}
        onPress={onPress}
        onHide={hide}
        fontSize={fontSize}
        center={center}
      />
    </Modal>
  )
}

export default forwardRef(Component) as <M extends Menus>(
  p: MenuProps<M> & { ref?: Ref<MenuType> }
) => JSX.Element | null
