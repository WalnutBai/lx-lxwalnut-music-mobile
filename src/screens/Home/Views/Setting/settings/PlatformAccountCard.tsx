import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native'
import ConfirmAlert, { type ConfirmAlertType } from '@/components/common/ConfirmAlert'
import Image from '@/components/common/Image'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { SectionCard } from '../components/Section'

type AccountInfo = {
  name: string
  avatar: string
}

interface Props {
  platform: string
  cookie: string
  loadAccount: () => Promise<AccountInfo>
  onLogin: () => void
  onLogout: () => void
}

export default memo(({ platform, cookie, loadAccount, onLogin, onLogout }: Props) => {
  const theme = useTheme()
  const [account, setAccount] = useState<AccountInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const confirmRef = useRef<ConfirmAlertType>(null)

  useEffect(() => {
    let active = true
    setAccount(null)
    if (!cookie) {
      setLoading(false)
      return () => {
        active = false
      }
    }

    setLoading(true)
    void loadAccount()
      .then((info) => {
        if (active) setAccount(info)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [cookie, loadAccount])

  const loggedIn = Boolean(cookie)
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
          <Image url={account?.avatar} style={styles.avatar} />
          <View style={styles.info}>
            <Text size={16} weight="600" numberOfLines={1}>
              {account?.name || (loggedIn ? `${platform}用户` : `${platform}登录`)}
            </Text>
            <Text size={12} color={theme['c-font-label']} numberOfLines={1}>
              {loading ? '正在读取账号信息…' : loggedIn ? '点击进入登录页' : '未登录，点击登录'}
            </Text>
          </View>
          {loading ? <ActivityIndicator size="small" color={theme['c-primary']} /> : null}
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
  avatar: { width: 52, height: 52, borderRadius: 26 },
  info: { flex: 1, gap: 4, marginHorizontal: 12 },
  logout: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
