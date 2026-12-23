import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { StyleSheet, TouchableOpacity, View } from 'react-native'
import { useI18n } from '@/lang'
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import Modal, { type ModalType } from '@/components/common/Modal'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useStatusbarHeight } from '@/store/common/hook'
import { useTheme } from '@/store/theme/hook'

export interface WebLoginFrameType {
  setVisible: (visible: boolean) => void
}

export interface WebLoginAction {
  label: string
  color: string
  onPress: () => void
  icon?: ComponentProps<typeof Icon>['name']
}

interface WebLoginFrameProps {
  title: string
  onClose: () => void
  rightAction?: WebLoginAction
  loading?: boolean
  loadingText?: string
  footer?: ReactNode
  children: ReactNode
}

const WebLoginSpinner = () => {
  const spin = useSharedValue(0)

  useEffect(() => {
    spin.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1)
    return () => {
      cancelAnimation(spin)
    }
  }, [spin])

  const spinStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }))

  return <Animated.View style={[styles.spinner, spinStyle]} />
}

const WebLoginLoading = ({ text }: { text: string }) => {
  const theme = useTheme()
  return (
    <View style={styles.loadingOverlay}>
      <WebLoginSpinner />
      <Text size={14} color={theme['c-font-label']} style={styles.loadingText}>
        {text}
      </Text>
    </View>
  )
}

export const WebLoginFooter = ({
  tip,
  actionLabel,
  actionColor,
  onAction,
}: {
  tip: string
  actionLabel: string
  actionColor: string
  onAction: () => void
}) => {
  const theme = useTheme()
  return (
    <View
      style={[
        styles.footer,
        {
          backgroundColor: theme['c-page-base'],
          borderTopColor: theme['c-border-background'],
        },
      ]}
    >
      <View style={styles.footerCard}>
        <Icon name="help" size={14} color="#ff6b6b" />
        <Text size={13} style={styles.footerTip}>
          {tip}
        </Text>
      </View>
      <TouchableOpacity
        onPress={onAction}
        style={[styles.footerBtn, { backgroundColor: actionColor }]}
        activeOpacity={0.8}
      >
        <Text size={16} color="#ffffff" style={styles.footerBtnText}>
          {actionLabel}
        </Text>
      </TouchableOpacity>
    </View>
  )
}

export const WebLoginFrame = forwardRef<WebLoginFrameType, WebLoginFrameProps>((props, ref) => {
  const {
    title,
    onClose,
    rightAction,
    loading = false,
    loadingText,
    footer,
    children,
  } = props
  const t = useI18n()
  const modalRef = useRef<ModalType>(null)
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()

  useImperativeHandle(
    ref,
    () => ({
      setVisible(visible) {
        modalRef.current?.setVisible(visible)
      },
    }),
    []
  )

  return (
    <Modal ref={modalRef} statusBarPadding={false} bgHide={false} bgColor={theme['c-page-base']}>
      <View style={[styles.container, { backgroundColor: theme['c-page-base'] }]}>
        <View
          style={[
            styles.header,
            {
              height: 56 + statusBarHeight,
              paddingTop: statusBarHeight,
              backgroundColor: theme['c-page-base'],
              borderBottomColor: theme['c-border-background'],
            },
          ]}
        >
          <TouchableOpacity onPress={onClose} style={styles.backBtn} activeOpacity={0.6}>
            <Icon name="chevron-left" size={26} color={theme['c-font']} />
          </TouchableOpacity>
          <Text size={18} style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {rightAction ? (
            <TouchableOpacity
              onPress={rightAction.onPress}
              style={[styles.rightBtn, { backgroundColor: rightAction.color }]}
              activeOpacity={0.8}
            >
              {rightAction.icon ? <Icon name={rightAction.icon} size={14} color="#ffffff" /> : null}
              <Text size={13} color="#ffffff">
                {rightAction.label}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.backBtn} />
          )}
        </View>
        <View style={styles.body}>
          {children}
          {loading ? <WebLoginLoading text={loadingText ?? t('loading_web_login')} /> : null}
        </View>
        {footer}
      </View>
    </Modal>
  )
})

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    marginLeft: 2,
    fontWeight: '600',
  },
  rightBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  body: {
    flex: 1,
    backgroundColor: '#ffffff',
    position: 'relative',
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff',
    zIndex: 100,
  },
  loadingText: {
    marginTop: 12,
  },
  spinner: {
    width: 40,
    height: 40,
    borderWidth: 3,
    borderColor: '#e8e8e8',
    borderTopColor: '#1677ff',
    borderRadius: 20,
  },
  footer: {
    padding: 16,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#ffd6d6',
    backgroundColor: '#fff5f5',
  },
  footerTip: {
    flex: 1,
    color: '#ff6b6b',
  },
  footerBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBtnText: {
    fontWeight: '600',
  },
})

export default WebLoginFrame
