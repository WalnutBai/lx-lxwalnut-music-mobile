import { forwardRef, useImperativeHandle, useRef } from 'react'
import { StyleSheet, View, ScrollView } from 'react-native'
import Dialog, { type DialogType } from './Dialog'
import Button from './Button'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang/index'
import { useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import Text from './Text'


export interface ConfirmAlertProps {
  onCancel?: () => void
  onHide?: () => void
  onConfirm?: () => void
  keyHide?: boolean
  bgHide?: boolean
  closeBtn?: boolean
  title?: string
  text?: string
  cancelText?: string
  confirmText?: string
  showConfirm?: boolean
  disabledConfirm?: boolean
  reverseBtn?: boolean
  children?: React.ReactNode | React.ReactNode[]
  middleText?: string
  onMiddle?: () => void
  showMiddle?: boolean
  width?: `${number}%`
}

export interface ConfirmAlertType {
  setVisible: (visible: boolean) => void
}

export default forwardRef<ConfirmAlertType, ConfirmAlertProps>(
  (
    {
      onHide,
      onCancel,
      onConfirm = () => {},
      keyHide,
      bgHide,
      closeBtn,
      title = '',
      text = '',
      cancelText = '',
      confirmText = '',
      showConfirm = true,
      disabledConfirm = false,
      children,
      reverseBtn = false,
      middleText = '',
      onMiddle = () => {},
      showMiddle = false,
      width,
    }: ConfirmAlertProps,
    ref
  ) => {
    const theme = useTheme()
    const t = useI18n()
    const { width: windowWidth } = useWindowSize()
    const k = getPageScaleSoft(windowWidth)
    const s = (v: number) => Math.round(v * k)

    const dialogRef = useRef<DialogType>(null)

    useImperativeHandle(ref, () => ({
      setVisible(visible: boolean) {
        dialogRef.current?.setVisible(visible)
      },
    }))

    const handleCancel = () => {
      onCancel?.()
      dialogRef.current?.setVisible(false)
    }

    const btnCount = 1 + (showMiddle ? 1 : 0) + (showConfirm ? 1 : 0)
    const verticalButtons = btnCount >= 3
    const btnLayout = verticalButtons ? { width: '100%' as const, flex: 0 } : { flex: 1 }

    const secondaryBtnStyle = {
      ...styles.btn,
      ...btnLayout,
      height: s(44),
      borderRadius: s(22),
      backgroundColor: theme['c-surface'],
      borderColor: theme['c-surface-border'],
    }

    return (
      <Dialog
        onHide={onHide}
        keyHide={keyHide}
        bgHide={bgHide}
        closeBtn={closeBtn}
        title={title}
        width={width}
        ref={dialogRef}
      >
        <View style={{ ...styles.main, paddingHorizontal: s(16), paddingTop: s(4) }}>
          <ScrollView style={styles.content} keyboardShouldPersistTaps={'always'}>
            {children ?? <Text>{text}</Text>}
          </ScrollView>
        </View>
        <View
          style={{
            ...styles.btns,
            flexDirection: verticalButtons
              ? 'column'
              : reverseBtn
                ? 'row-reverse'
                : 'row',
            gap: s(10),
            paddingHorizontal: s(16),
            paddingBottom: s(16),
            paddingTop: s(4),
          }}
        >
          <Button style={secondaryBtnStyle} onPress={handleCancel}>
            <Text color={theme['c-font']} numberOfLines={1}>
              {cancelText || t('cancel')}
            </Text>
          </Button>
          {showMiddle ? (
            <Button style={secondaryBtnStyle} onPress={onMiddle}>
              <Text color={theme['c-font']} numberOfLines={1}>
                {middleText}
              </Text>
            </Button>
          ) : null}
          {showConfirm ? (
            <Button
              style={{
                ...styles.btn,
                ...btnLayout,
                height: s(44),
                borderRadius: s(22),
                backgroundColor: theme['c-primary'],
                borderColor: theme['c-primary'],
              }}
              onPress={onConfirm}
              disabled={disabledConfirm}
            >
              <Text color={theme['c-on-primary']} numberOfLines={1}>
                {confirmText || t('confirm')}
              </Text>
            </Button>
          ) : null}
        </View>
      </Dialog>
    )
  }
)

const styles = createStyle({
  main: {
    flexShrink: 1,
  },
  content: {
    flexGrow: 0,
  },
  btns: {
    alignItems: 'center',
  },
  btn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
})
