import { Children, Fragment, type ComponentProps, type ReactNode } from 'react'
import { useI18n } from '@/lang'
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import WebView from 'react-native-webview'

import { Icon } from '@/components/common/Icon'
import Input from '@/components/common/Input'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import Text from '@/components/common/Text'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'

const useScale = () => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return (value: number) => Math.round(value * k)
}

interface LoginPageProps {
  title: string
  onClose: () => void
  children: ReactNode
}

export const LoginPage = ({ title, onClose, children }: LoginPageProps) => {
  const t = useI18n()
  const theme = useTheme()
  const surface = useSurface()
  const statusBarHeight = useStatusbarHeight()
  const s = useScale()

  return (
    <View
      style={[
        styles.page,
        { backgroundColor: theme['c-page-base'] || theme['c-content-background'] },
      ]}
    >
      <PanelSheetBackground />
      <View
        style={[
          styles.header,
          {
            height: statusBarHeight + s(46),
            paddingTop: statusBarHeight,
            paddingHorizontal: s(6),
            backgroundColor: surface.surface,
          },
        ]}
      >
        <TouchableOpacity
          onPress={onClose}
          style={[styles.headerBtn, { width: s(36), height: s(36) }]}
          activeOpacity={0.5}
          accessibilityRole="button"
          accessibilityLabel={t('back')}
        >
          <Icon name="chevron-left" rawSize={s(20)} color={theme['c-font']} />
        </TouchableOpacity>
        <Text size={15} numberOfLines={1} style={styles.headerTitle}>
          {title}
        </Text>
        <View style={{ width: s(38) }} />
      </View>
      {children}
    </View>
  )
}

export const LoginScroll = ({ children }: { children: ReactNode }) => {
  const s = useScale()
  return (
    <ScrollView
      style={styles.flex}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: s(16),
        paddingTop: s(18),
        paddingBottom: s(20),
      }}
    >
      {children}
    </ScrollView>
  )
}

export const LoginActions = ({ children }: { children: ReactNode }) => {
  const s = useScale()
  return (
    <View style={{ paddingHorizontal: s(16), paddingTop: s(8), paddingBottom: s(16) }}>
      {children}
    </View>
  )
}

interface LoginCardProps {
  title?: string
  children: ReactNode
}

export const LoginCard = ({ title, children }: LoginCardProps) => {
  const theme = useTheme()
  const surface = useSurface()
  const s = useScale()
  const items = Children.toArray(children)

  return (
    <View>
      {title ? (
        <Text
          size={12}
          color={theme['c-font-label']}
          style={{ marginBottom: s(6), paddingLeft: s(4) }}
        >
          {title}
        </Text>
      ) : null}
      <View
        style={[
          styles.card,
          {
            backgroundColor: surface.surface,
            borderColor: surface.border,
            borderRadius: s(12),
          },
        ]}
      >
        {items.map((child, index) => (
          <Fragment key={index}>
            {index > 0 ? (
              <View
                style={[
                  styles.divider,
                  { marginLeft: s(16), backgroundColor: theme['c-surface-border'] },
                ]}
              />
            ) : null}
            {child}
          </Fragment>
        ))}
      </View>
    </View>
  )
}

interface LoginFieldProps extends Omit<ComponentProps<typeof Input>, 'style'> {
  prefix?: string
  accessory?: ReactNode
}

export const LoginField = ({ prefix, accessory, ...props }: LoginFieldProps) => {
  const theme = useTheme()
  const s = useScale()

  return (
    <View
      style={[
        styles.field,
        {
          height: s(46),
          paddingLeft: s(16),
          paddingRight: accessory ? s(8) : s(16),
          gap: s(8),
        },
      ]}
    >
      {prefix ? (
        <Text size={14} color={theme['c-font-label']}>
          {prefix}
        </Text>
      ) : null}
      <Input
        style={{ fontSize: s(14), height: s(38), paddingLeft: 0 }}
        placeholderTextColor={theme['c-font-label']}
        selectionColor={theme['c-primary']}
        {...props}
      />
      {accessory}
    </View>
  )
}

interface LoginCodeButtonProps {
  disabled?: boolean
  onPress: () => void
  children: ReactNode
}

export const LoginCodeButton = ({ disabled, onPress, children }: LoginCodeButtonProps) => {
  const theme = useTheme()
  const s = useScale()

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.6}
      accessibilityRole="button"
      style={[styles.codeBtn, { height: s(30), paddingHorizontal: s(6) }]}
    >
      <Text size={12} color={disabled ? theme['c-font-label'] : theme['c-primary']}>
        {children}
      </Text>
    </TouchableOpacity>
  )
}

interface LoginButtonProps {
  label: string
  disabled?: boolean
  onPress: () => void
}

export const LoginButton = ({ label, disabled, onPress }: LoginButtonProps) => {
  const theme = useTheme()
  const s = useScale()

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.85}
      accessibilityRole="button"
      style={[
        styles.submit,
        {
          height: s(44),
          borderRadius: s(22),
          marginTop: s(16),
          backgroundColor: theme['c-primary'],
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Text size={15} color={theme['c-on-primary'] || '#fff'} style={{ fontWeight: '600' }}>
        {label}
      </Text>
    </TouchableOpacity>
  )
}

export const LoginTip = ({ children }: { children: ReactNode }) => {
  const theme = useTheme()
  const s = useScale()
  return (
    <Text
      size={11}
      color={theme['c-font-label']}
      style={{
        marginTop: s(10),
        textAlign: 'center',
        lineHeight: s(15),
        paddingHorizontal: s(12),
        opacity: 0.75,
      }}
    >
      {children}
    </Text>
  )
}

interface LoginVerifyOverlayProps {
  source: ComponentProps<typeof WebView>['source']
  onClose: () => void
  onMessage?: (event: { nativeEvent: { data: string } }) => void
  webViewProps?: Partial<ComponentProps<typeof WebView>>
  hint?: string
  footer?: ReactNode
}

export const LoginVerifyOverlay = ({
  source,
  onClose,
  onMessage,
  webViewProps,
  hint,
  footer,
}: LoginVerifyOverlayProps) => {
  const t = useI18n()
  const theme = useTheme()
  const s = useScale()

  return (
    <View style={styles.overlay}>
      <LoginPage title={t('security_verify')} onClose={onClose}>
        <View style={[styles.webWrap, { backgroundColor: '#fff' }]}>
          <WebView
            source={source}
            onMessage={onMessage}
            style={styles.flex}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled={false}
            incognito
            nestedScrollEnabled
            overScrollMode="never"
            bounces={false}
            setSupportMultipleWindows={false}
            {...webViewProps}
          />
        </View>
        {footer ? <LoginActions>{footer}</LoginActions> : null}
        {hint ? (
          <Text
            size={11}
            color={theme['c-font-label']}
            style={{ textAlign: 'center', paddingBottom: s(12), paddingHorizontal: s(20) }}
          >
            {hint}
          </Text>
        ) : null}
      </LoginPage>
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center' },
  headerBtn: { alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '600' },
  card: { borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth },
  field: { flexDirection: 'row', alignItems: 'center' },
  codeBtn: { alignItems: 'center', justifyContent: 'center' },
  submit: { alignItems: 'center', justifyContent: 'center' },
  overlay: { ...StyleSheet.absoluteFillObject },
  webWrap: { flex: 1 },
})
