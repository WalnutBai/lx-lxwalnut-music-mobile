import { memo, type ReactNode, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { toast } from '@/utils/tools'
import { type PlatformAccountId, usePlatformAccount } from '@/core/platformAccount'
import { SectionCard } from '../components/Section'

const STATUS_TEXT = {
  loggedOut: '点击进入登录页面',
  unchecked: 'Cookie待检查，下拉刷新',
  checking: '正在检查Cookie…',
  valid: 'Cookie有效',
  expired: 'Cookie过期点击重新登录',
  error: 'Cookie检查失败，下拉重试',
} as const

interface Props {
  accountId: PlatformAccountId
  platform: string
  cookie: string
  onLogin: () => void
  onLogout: () => void
  cookieInput: ReactNode
  /** 手动触发 CK 续期（网易/QQ 专属）。返回给用户的 toast 文案；返回空串表示静默。 */
  onRefresh?: () => Promise<string | void>
}

export default memo(({ accountId, platform, cookie, onLogin, onLogout, cookieInput, onRefresh }: Props) => {
  const theme = useTheme()
  const { profile, status } = usePlatformAccount(accountId, cookie)
  const confirmRef = useRef<ConfirmAlertType>(null)
  const [cookieExpanded, setCookieExpanded] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const loggedIn = Boolean(cookie)

  const handleRefresh = async () => {
    if (!onRefresh || refreshing) return
    setRefreshing(true)
    try {
      const message = await onRefresh()
      if (message) toast(message, 'long')
    } catch (error) {
      toast(error instanceof Error ? error.message : '续期失败，请稍后重试', 'long')
    } finally {
      setRefreshing(false)
    }
  }
  return (
    <>
      <SectionCard contentStyle={styles.card}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${platform}${loggedIn ? '账号' : '登录'}`}
          activeOpacity={0.7}
          onPress={onLogin}
          style={styles.content}
        >
          <Image url={profile?.avatar} style={styles.avatar} />
          <View style={styles.info}>
            <Text size={16} weight="600" numberOfLines={1}>
              {profile?.name || (loggedIn ? `${platform}用户` : `${platform}登录`)}
            </Text>
            <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
              {STATUS_TEXT[status]}
            </Text>
          </View>
          {loggedIn && onRefresh ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`手动续期${platform}CK`}
              hitSlop={8}
              disabled={refreshing}
              onPress={(event) => {
                event.stopPropagation()
                void handleRefresh()
              }}
              style={[styles.ckButton, { borderColor: theme['c-border-background'] }]}
            >
              {refreshing ? (
                <ActivityIndicator size="small" color={theme['c-primary']} />
              ) : (
                <Text size={12} weight="600" color={theme['c-font-label']}>
                  续期
                </Text>
              )}
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${cookieExpanded ? '收起' : '展开'}${platform} CK`}
            hitSlop={8}
            onPress={(event) => {
              event.stopPropagation()
              setCookieExpanded((expanded) => !expanded)
            }}
            style={[styles.ckButton, { borderColor: theme['c-border-background'] }]}
          >
            <Text size={12} weight="600" color={theme['c-font-label']}>
              CK
            </Text>
          </TouchableOpacity>
          {status === 'checking' ? (
            <ActivityIndicator size="small" color={theme['c-primary']} />
          ) : null}
          {loggedIn ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`退出${platform}`}
              hitSlop={8}
              onPress={(event) => {
                event.stopPropagation()
                confirmRef.current?.setVisible(true)
              }}
              style={styles.logout}
            >
              <Icon name="exit" size={19} color={theme['c-font-label']} />
            </TouchableOpacity>
          ) : (
            <Icon name="chevron-right" size={17} color={theme['c-font-label']} />
          )}
        </TouchableOpacity>
        <View
          style={[
            styles.cookieContent,
            { borderTopColor: theme['c-border-background'] },
            !cookieExpanded && styles.cookieContentHidden,
          ]}
        >
          {cookieInput}
        </View>
      </SectionCard>
      <ConfirmAlert
        ref={confirmRef}
        title="退出登录"
        text={`确定退出${platform}吗？`}
        onConfirm={() => {
          onLogout()
          confirmRef.current?.setVisible(false)
        }}
        confirmText="退出登录"
        cancelText="取消"
      />
    </>
  )
})

const styles = StyleSheet.create({
  card: { paddingHorizontal: 0, paddingVertical: 0 },
  content: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  ckButton: {
    minWidth: 42,
    height: 32,
    paddingHorizontal: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  cookieContent: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    paddingRight: 16,
  },
  cookieContentHidden: { display: 'none' },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  info: { flex: 1, gap: 4, marginHorizontal: 12 },
  logout: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
