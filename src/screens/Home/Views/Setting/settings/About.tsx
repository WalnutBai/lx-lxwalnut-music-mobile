import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, Easing, Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'

import AppLogo from '@/components/common/AppLogo'
import Dialog, { type DialogType } from '@/components/common/Dialog'
import { Icon } from '@/components/common/Icon'
import Modal, { type ModalType } from '@/components/common/Modal'
import Switch from '@/components/common/Switch'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useSurface, useTheme } from '@/store/theme/hook'
import { useVersionInfo } from '@/store/version/hook'
import { updateSetting } from '@/core/common'
import { checkUpdate, showModal as showVersionModal } from '@/core/version'
import { openAnnouncement } from '@/core/announcement'
import { showPactModal } from '@/navigation'
import { createStyle, openUrl } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { setHeaderActions } from '@/screens/Home/Vertical/headerActions'
import { buildInfo } from '@/config/buildInfo'

const HEADER_ACTIONS_NAV_ID = 'nav_setting'
const CARD_ANIM_COUNT = 8

const APP_NAME = 'LX-X Music'
const REPO = 'https://github.com/WalnutBai/lx-lxwalnut-music-mobile'
const ORIGINAL_REPO = 'https://github.com/souvenp/lx-netease-music-mobile'
const UPSTREAM_REPO = 'https://github.com/lyswhut/lx-music-mobile'
const REFERENCE_REPO = 'https://github.com/Toskysun/MusicFree'

const useScale = () => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return useCallback((size: number) => Math.round(size * k), [k])
}

const bounceScale = (scale: Animated.Value) => {
  Animated.sequence([
    Animated.spring(scale, { toValue: 0.96, friction: 3, tension: 100, useNativeDriver: true }),
    Animated.spring(scale, { toValue: 1, friction: 3, tension: 100, useNativeDriver: true }),
  ]).start()
}

interface CardProps {
  title?: string
  plain?: boolean
  height: number
  opacity: Animated.Value
  scale: Animated.Value
  onPress?: () => void
  children: ReactNode
}

const Card = ({
  title,
  plain = false,
  height,
  opacity,
  scale,
  onPress,
  children,
}: CardProps) => {
  const theme = useTheme()
  const surface = useSurface()
  const s = useScale()

  const content = plain ? (
    children
  ) : (
    <View style={{ paddingHorizontal: s(14) }}>
      {title ? (
        <Text size={13} color={theme['c-font-label']} style={{ marginBottom: s(6) }}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  )

  return (
    <Animated.View
      style={{
        height,
        justifyContent: 'center',
        marginBottom: s(10),
        borderRadius: s(12),
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: surface.border,
        backgroundColor: surface.surface,
        overflow: 'hidden',
        opacity,
        transform: [{ scale }],
      }}
    >
      {onPress ? (
        <TouchableOpacity
          style={{ height: '100%', justifyContent: 'center' }}
          activeOpacity={1}
          onPress={() => {
            bounceScale(scale)
            onPress()
          }}
        >
          {content}
        </TouchableOpacity>
      ) : (
        content
      )}
    </Animated.View>
  )
}

const LinkValue = ({ url }: { url: string }) => {
  const theme = useTheme()

  return (
    <Text size={14} color={theme['c-primary-font']} style={styles.link} numberOfLines={2}>
      {url}
    </Text>
  )
}

interface ActionRowProps {
  label: string
  desc?: string
  first?: boolean
  disabled?: boolean
  onPress?: () => void
  right?: ReactNode
}

const ActionRow = ({
  label,
  desc,
  first = false,
  disabled = false,
  onPress,
  right,
}: ActionRowProps) => {
  const theme = useTheme()
  const surface = useSurface()
  const s = useScale()

  return (
    <TouchableOpacity
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: s(48),
        paddingHorizontal: s(14),
        paddingVertical: s(10),
        opacity: disabled ? 0.5 : 1,
        ...(first
          ? null
          : { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: surface.border }),
      }}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={disabled || !onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={{ flex: 1, marginRight: s(10) }}>
        <Text size={15}>{label}</Text>
        {desc ? (
          <Text size={12} color={theme['c-font-label']} style={{ marginTop: s(2) }}>
            {desc}
          </Text>
        ) : null}
      </View>
      {right ??
        (onPress ? (
          <Icon name="chevron-right" rawSize={s(16)} color={theme['c-font-label']} />
        ) : null)}
    </TouchableOpacity>
  )
}

export default memo(() => {
  const theme = useTheme()
  const surface = useSurface()
  const t = useI18n()
  const s = useScale()
  const versionInfo = useVersionInfo()
  const version = versionInfo.version || process.versions.app
  const autoCheckUpdate = useSettingValue('version.autoCheckUpdate')
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isLoadingAnnouncement, setIsLoadingAnnouncement] = useState(false)
  const sponsorRef = useRef<ModalType>(null)
  const disclaimerRef = useRef<DialogType>(null)
  const updateRef = useRef<DialogType>(null)

  const cardHeight = s(78)
  const cardAnims = useRef(
    Array.from({ length: CARD_ANIM_COUNT }, () => ({
      opacity: new Animated.Value(0),
      scale: new Animated.Value(0.9),
    }))
  ).current

  useEffect(() => {
    const animation = Animated.stagger(
      70,
      cardAnims.map((item) =>
        Animated.parallel([
          Animated.timing(item.opacity, {
            toValue: 1,
            duration: 420,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.spring(item.scale, {
            toValue: 1,
            friction: 6,
            tension: 70,
            useNativeDriver: true,
          }),
        ])
      )
    )
    animation.start()
    return () => animation.stop()
  }, [cardAnims])

  const handleOpenPact = () => {
    showPactModal()
  }

  const handleOpenDisclaimer = () => {
    disclaimerRef.current?.setVisible(true)
  }

  const closeUpdateDialogThen = (action: () => void) => {
    updateRef.current?.setVisible(false)
    setTimeout(action, 200)
  }

  const handleOpenVersionModal = () => {
    void showVersionModal()
  }

  const handleOpenAnnouncement = useCallback(async () => {
    if (isLoadingAnnouncement) return
    setIsLoadingAnnouncement(true)
    try {
      await openAnnouncement()
    } finally {
      setIsLoadingAnnouncement(false)
    }
  }, [isLoadingAnnouncement])

  const handleCheckUpdate = useCallback(async () => {
    if (isCheckingUpdate) return
    setIsCheckingUpdate(true)
    try {
      await checkUpdate()
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [isCheckingUpdate])

  const handleAutoCheckUpdateChange = (enable: boolean) => {
    updateSetting({ 'version.autoCheckUpdate': enable })
  }

  const updateDesc = versionInfo.isUnknown
    ? t('version_tip_unknown')
    : versionInfo.isLatest
      ? t('version_tip_latest')
      : versionInfo.newVersion?.version
        ? `新版本 ${versionInfo.newVersion.version}`
        : undefined

  const headerEntries = useMemo(() => {
    const entryStyle = [
      styles.headerEntry,
      {
        height: s(30),
        paddingHorizontal: s(9),
        borderColor: surface.border,
        backgroundColor: surface.surface,
      },
    ]
    const labelStyle = { marginLeft: s(4) }
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(5) }}>
        <TouchableOpacity
          style={entryStyle}
          onPress={() => {
            void handleOpenAnnouncement()
          }}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="公告"
        >
          <Icon name="comment" rawSize={s(14)} color={theme['c-primary']} />
          <Text size={12} color={theme['c-primary-font']} style={labelStyle} numberOfLines={1}>
            公告
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={entryStyle}
          onPress={() => {
            updateRef.current?.setVisible(true)
          }}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="更新"
        >
          <Icon name="available_updates" rawSize={s(14)} color={theme['c-primary']} />
          <Text size={12} color={theme['c-primary-font']} style={labelStyle} numberOfLines={1}>
            更新
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={entryStyle}
          onPress={() => {
            sponsorRef.current?.setVisible(true)
          }}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="赞助"
        >
          <Icon name="love" rawSize={s(13)} color={theme['c-primary']} />
          <Text size={12} color={theme['c-primary-font']} style={labelStyle} numberOfLines={1}>
            赞助
          </Text>
        </TouchableOpacity>
      </View>
    )
  }, [handleOpenAnnouncement, s, surface.border, surface.surface, theme])

  useEffect(() => {
    setHeaderActions(HEADER_ACTIONS_NAV_ID, headerEntries)
    return () => setHeaderActions(HEADER_ACTIONS_NAV_ID, null)
  }, [headerEntries])

  return (
    <>
      <Animated.View
        style={{
          paddingTop: s(4),
          paddingBottom: s(16),
          opacity: cardAnims[0].opacity,
          transform: [{ scale: cardAnims[0].scale }],
        }}
      >
        <View style={styles.hero}>
          <View
            style={[
              styles.logoBox,
              {
                width: s(84),
                height: s(84),
                borderRadius: s(22),
                borderColor: surface.border,
                backgroundColor: surface.surface,
              },
            ]}
          >
            <AppLogo size={56} />
          </View>
          <Text size={20} style={{ fontWeight: '600', marginTop: s(12) }}>
            {APP_NAME}
          </Text>
          <Text size={13} color={theme['c-font-label']} style={{ marginTop: s(6) }}>
            版本 {version}
          </Text>
          <Text size={12} color={theme['c-font-label']} style={{ marginTop: s(4), opacity: 0.8 }}>
            构建时间: {buildInfo.buildTime}
          </Text>
        </View>
      </Animated.View>

      <Card
        title="许可协议"
        height={cardHeight}
        opacity={cardAnims[1].opacity}
        scale={cardAnims[1].scale}
        onPress={handleOpenPact}
      >
        <Text size={14}>点击查看许可协议</Text>
      </Card>

      <Card
        title="免责声明"
        height={cardHeight}
        opacity={cardAnims[2].opacity}
        scale={cardAnims[2].scale}
        onPress={handleOpenDisclaimer}
      >
        <Text size={14}>点击查看免责声明</Text>
      </Card>

      <Card
        plain
        height={cardHeight}
        opacity={cardAnims[3].opacity}
        scale={cardAnims[3].scale}
      >
        <ActionRow
          first
          label={t('setting_version_auto_check_update')}
          onPress={() => {
            bounceScale(cardAnims[3].scale)
            handleAutoCheckUpdateChange(!autoCheckUpdate)
          }}
          right={<Switch value={autoCheckUpdate} onChange={handleAutoCheckUpdateChange} />}
        />
      </Card>

      <Card
        title="本仓库"
        height={cardHeight}
        opacity={cardAnims[4].opacity}
        scale={cardAnims[4].scale}
        onPress={() => {
          void openUrl(REPO)
        }}
      >
        <LinkValue url={REPO} />
      </Card>

      <Card
        title="原项目"
        height={cardHeight}
        opacity={cardAnims[5].opacity}
        scale={cardAnims[5].scale}
        onPress={() => {
          void openUrl(ORIGINAL_REPO)
        }}
      >
        <LinkValue url={ORIGINAL_REPO} />
      </Card>

      <Card
        title="上游仓库"
        height={cardHeight}
        opacity={cardAnims[6].opacity}
        scale={cardAnims[6].scale}
        onPress={() => {
          void openUrl(UPSTREAM_REPO)
        }}
      >
        <LinkValue url={UPSTREAM_REPO} />
      </Card>

      <Card
        title="参考仓库"
        height={cardHeight}
        opacity={cardAnims[7].opacity}
        scale={cardAnims[7].scale}
        onPress={() => {
          void openUrl(REFERENCE_REPO)
        }}
      >
        <LinkValue url={REFERENCE_REPO} />
      </Card>

      <Dialog ref={disclaimerRef} title="免责声明" width="86%">
        <ScrollView
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: s(16), paddingBottom: s(16) }}
          keyboardShouldPersistTaps="always"
        >
          <Text size={14} style={{ lineHeight: s(22) }}>
            1.
            由于使用本项目产生的、因本协议或使用或无法使用本项目而引起的任何性质的直接、间接、特殊、偶然或结果性损害（包括但不限于商誉损失、停工、计算机故障等），均由使用者自行负责。
            {'\n\n'}
            2.
            本项目仅用于对技术可行性的探索及研究，不接受任何商业（包括但不限于广告等）合作及捐赠。
            {'\n\n'}
            3. 本项目不对数据来源的准确性负责，使用过程中产生的版权数据请在 24 小时内清除。
            {'\n\n'}
            4. 音乐平台不易，请尊重版权，支持正版。
            {'\n\n'}
            5.
            本软件完全免费，不存在任何付费功能，也不会通过付费、充值、会员等方式限制软件功能；本项目仅在
            GitHub
            以及内部测试群聊进行开发、测试与信息交流，未在其他任何频道、群组、公众号、网站或平台进行官方推广、宣传或发布。
          </Text>
        </ScrollView>
      </Dialog>

      <Dialog ref={updateRef} title="更新" width="80%">
        <View style={{ paddingBottom: s(12) }}>
          <ActionRow
            first
            label={t('version_btn_check_update')}
            desc={isCheckingUpdate ? '检查中...' : updateDesc}
            disabled={isCheckingUpdate}
            onPress={() => {
              closeUpdateDialogThen(handleCheckUpdate)
            }}
          />
          <ActionRow
            label={t('setting_version_show_ver_modal')}
            onPress={() => {
              closeUpdateDialogThen(handleOpenVersionModal)
            }}
          />
        </View>
      </Dialog>

      <Modal ref={sponsorRef} animationType="fade" transparent bgColor="rgba(0,0,0,0.5)">
        <View style={styles.sponsorWrap}>
          <View
            style={[
              styles.sponsorCard,
              {
                borderRadius: s(14),
                padding: s(18),
                backgroundColor: theme['c-popup-background'],
                borderColor: surface.border,
              },
            ]}
          >
            <Text size={16} style={{ fontWeight: '600', textAlign: 'center' }}>
              赞助
            </Text>
            <Text
              size={13}
              color={theme['c-font-label']}
              style={{ textAlign: 'center', marginTop: s(8), lineHeight: s(20) }}
            >
              如果 {APP_NAME} 对你有所帮助，欢迎赞助支持项目的持续开发与维护。
            </Text>
            <Image
              source={require('@/resources/images/sponsor-code.png')}
              style={{ width: s(220), height: s(220), alignSelf: 'center', marginTop: s(10) }}
              resizeMode="contain"
              accessibilityLabel="LX-X Music 赞助码"
            />
            <TouchableOpacity
              style={[
                styles.sponsorClose,
                {
                  marginTop: s(6),
                  paddingHorizontal: s(24),
                  paddingVertical: s(8),
                  borderRadius: s(8),
                  backgroundColor: theme['c-button-background'],
                },
              ]}
              onPress={() => {
                sponsorRef.current?.setVisible(false)
              }}
              activeOpacity={0.7}
            >
              <Text size={14} color={theme['c-button-font']}>
                {t('close')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  )
})

const styles = createStyle({
  headerEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  hero: {
    alignItems: 'center',
    marginTop: 2,
  },
  logoBox: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  link: {
    textDecorationLine: 'underline',
  },
  sponsorWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  sponsorCard: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  sponsorClose: {
    alignSelf: 'center',
  },
})
