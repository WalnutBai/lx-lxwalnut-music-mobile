import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Clipboard from '@react-native-clipboard/clipboard'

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
import { useAboutConfig } from '@/core/aboutConfig'
import { setSettingDetailTitle, updateSetting } from '@/core/common'
import { checkUpdate, showModal as showVersionModal } from '@/core/version'
import { openAnnouncement } from '@/core/announcement'
import { showPactModal } from '@/navigation'
import { createStyle, openUrl, toast } from '@/utils/tools'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
import { setHeaderActions } from '@/screens/Home/Vertical/headerActions'
import { buildInfo } from '@/config/buildInfo'

const HEADER_ACTIONS_NAV_ID = 'nav_setting'
const DETAIL_TITLE = '应用信息'
const ENTER_STEP_MS = 70
const ENTER_DURATION_MS = 420
const ENTER_MAX_INDEX = 8

const APP_NAME = 'LX-X Music'
const REPO = 'https://github.com/WalnutBai/lx-lxwalnut-music-mobile'
const ORIGINAL_REPO = 'https://github.com/souvenp/lx-netease-music-mobile'
const UPSTREAM_REPO = 'https://github.com/lyswhut/lx-music-mobile'
const REFERENCE_REPO = 'https://github.com/Toskysun/MusicFree'

const CONTRIBUTORS = [
  { name: 'WalnutBai', handle: '@WalnutBai' },
  { name: 'souvenp', handle: '@souvenp' },
  { name: 'lyswhut', handle: '@lyswhut' },
  { name: 'baiji6', handle: '@baiji6' },
]

const REF_REPOS = [
  {
    name: 'LX Music',
    author: 'lyswhut',
    license: 'Apache-2.0',
    url: UPSTREAM_REPO,
  },
  {
    name: 'LX-N MUSIC',
    author: 'souvenp',
    license: 'Apache-2.0',
    url: ORIGINAL_REPO,
  },
  {
    name: 'MusicFree',
    author: 'Toskysun',
    license: 'AGPL-3.0',
    url: REFERENCE_REPO,
  },
  {
    name: 'xiaomusic',
    author: 'hanxi',
    license: 'MIT',
    url: 'https://github.com/hanxi/xiaomusic',
  },
  {
    name: 'QQMusicApi',
    author: 'l-1124',
    license: 'GPL-3.0',
    url: 'https://github.com/l-1124/QQMusicApi',
  },
  {
    name: 'KuGouMusicApi',
    author: 'MakcRe',
    license: 'MIT',
    url: 'https://github.com/MakcRe/KuGouMusicApi',
  },
  {
    name: 'NeteaseCloudMusicApi',
    author: 'NeteaseCloudMusicApiEnhanced',
    license: 'MIT',
    url: 'https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced',
  },
]

type SubPage = 'contributors' | 'refs' | null

const useScale = () => {
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  return useCallback((size: number) => Math.round(size * k), [k])
}

const useEnterStyle = (index: number) => {
  const enter = useSharedValue(0)

  useEffect(() => {
    enter.value = withDelay(
      Math.min(index, ENTER_MAX_INDEX) * ENTER_STEP_MS,
      withTiming(1, { duration: ENTER_DURATION_MS, easing: Easing.out(Easing.cubic) })
    )
  }, [enter, index])

  return useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 14 }, { scale: 0.94 + enter.value * 0.06 }],
  }))
}

interface CardProps {
  title?: string
  index: number
  height: number
  arrow?: boolean
  onPress?: () => void
  children: ReactNode
}

const Card = ({ title, index, height, arrow = false, onPress, children }: CardProps) => {
  const theme = useTheme()
  const surface = useSurface()
  const s = useScale()
  const enterStyle = useEnterStyle(index)
  const press = useSharedValue(1)

  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
  }))

  return (
    <Animated.View
      style={[
        {
          height,
          marginBottom: s(10),
          borderRadius: s(12),
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: surface.border,
          backgroundColor: surface.surface,
          overflow: 'hidden',
        },
        enterStyle,
      ]}
    >
      <Animated.View style={[{ flex: 1, justifyContent: 'center' }, pressStyle]}>
        <TouchableOpacity
          style={{ flex: 1, justifyContent: 'center' }}
          activeOpacity={1}
          disabled={!onPress}
          onPressIn={() => {
            press.value = withSpring(0.96, { damping: 18, stiffness: 320 })
          }}
          onPressOut={() => {
            press.value = withSpring(1, { damping: 18, stiffness: 320 })
          }}
          onPress={onPress}
          accessibilityRole={onPress ? 'button' : undefined}
          accessibilityLabel={title}
        >
          <View style={{ paddingHorizontal: s(14) }}>
            {title ? (
              <Text size={13} color={theme['c-font-label']} style={{ marginBottom: s(6) }}>
                {title}
              </Text>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
              {arrow ? (
                <Icon name="chevron-right" rawSize={s(16)} color={theme['c-font-label']} />
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      </Animated.View>
    </Animated.View>
  )
}

const Hero = ({ version }: { version: string }) => {
  const theme = useTheme()
  const surface = useSurface()
  const s = useScale()
  const enterStyle = useEnterStyle(0)

  return (
    <Animated.View style={[{ paddingTop: s(4), paddingBottom: s(16) }, enterStyle]}>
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
  const aboutConfig = useAboutConfig()
  const communityGroup = aboutConfig?.communityGroup ?? null
  const showSponsor = aboutConfig?.showSponsor === true
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)
  const [isLoadingAnnouncement, setIsLoadingAnnouncement] = useState(false)
  const [subPage, setSubPage] = useState<SubPage>(null)
  const sponsorRef = useRef<ModalType>(null)
  const disclaimerRef = useRef<DialogType>(null)
  const updateRef = useRef<DialogType>(null)

  const cardHeight = s(78)
  const personHeight = s(68)

  const handleOpenPact = () => {
    showPactModal()
  }

  const handleOpenDisclaimer = () => {
    disclaimerRef.current?.setVisible(true)
  }

  const handleCopyCommunityGroup = () => {
    if (!communityGroup) return
    void Clipboard.setString(communityGroup.groupId)
    toast(t('copied_to_clipboard'))
  }

  const handleOpenVersionModal = () => {
    void showVersionModal()
  }

  const closeUpdateDialogThen = (action: () => void) => {
    updateRef.current?.setVisible(false)
    setTimeout(action, 200)
  }

  const openSubPage = (page: Exclude<SubPage, null>) => {
    setSubPage(page)
    setSettingDetailTitle(page === 'contributors' ? '贡献者' : '引用仓库')
  }

  useEffect(() => {
    if (!subPage) return
    const handler = () => {
      setSubPage(null)
      setSettingDetailTitle(DETAIL_TITLE)
      return true
    }
    const prev = global.lx.settingDetailBackHandler
    global.lx.settingDetailBackHandler = handler
    return () => {
      if (global.lx.settingDetailBackHandler === handler) global.lx.settingDetailBackHandler = prev
    }
  }, [subPage])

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
        {showSponsor ? (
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
        ) : null}
      </View>
    )
  }, [handleOpenAnnouncement, showSponsor, s, surface.border, surface.surface, theme])

  useEffect(() => {
    setHeaderActions(HEADER_ACTIONS_NAV_ID, headerEntries)
    return () => setHeaderActions(HEADER_ACTIONS_NAV_ID, null)
  }, [headerEntries])

  return (
    <>
      {subPage === null ? <Hero version={version} /> : null}

      {subPage === 'contributors' ? (
        <>
          {CONTRIBUTORS.map((item, index) => (
            <Card
              key={item.handle}
              index={index}
              height={personHeight}
              arrow
              onPress={() => {
                void openUrl(`https://github.com/${item.handle.replace('@', '')}`)
              }}
            >
              <Text size={16} style={{ fontWeight: '600' }}>
                {item.name}
              </Text>
              <Text size={13} color={theme['c-font-label']} style={{ marginTop: s(4) }}>
                {item.handle}
              </Text>
            </Card>
          ))}
        </>
      ) : subPage === 'refs' ? (
        <>
          <Text
            size={13}
            color={theme['c-font-label']}
            style={{ marginLeft: s(4), marginTop: s(2), marginBottom: s(8) }}
          >
            开源项目
          </Text>
          {REF_REPOS.map((item, index) => (
            <Card
              key={item.url}
              index={index}
              height={personHeight}
              arrow
              onPress={() => {
                void openUrl(item.url)
              }}
            >
              <Text size={16} style={{ fontWeight: '600' }} numberOfLines={1}>
                {item.name}
              </Text>
              <Text
                size={13}
                color={theme['c-font-label']}
                style={{ marginTop: s(4) }}
                numberOfLines={2}
              >
                {item.author} | {item.license}
              </Text>
            </Card>
          ))}
        </>
      ) : (
        <>
          <Card title="许可协议" index={1} height={cardHeight} onPress={handleOpenPact}>
            <Text size={14}>点击查看许可协议</Text>
          </Card>

          <Card title="免责声明" index={2} height={cardHeight} onPress={handleOpenDisclaimer}>
            <Text size={14}>点击查看免责声明</Text>
          </Card>

          <Card
            title="本仓库"
            index={3}
            height={cardHeight}
            arrow
            onPress={() => {
              void openUrl(REPO)
            }}
          >
            <Text size={14}>查看本仓库</Text>
          </Card>

          <Card
            title="贡献者"
            index={4}
            height={cardHeight}
            arrow
            onPress={() => {
              openSubPage('contributors')
            }}
          >
            <Text size={14}>查看贡献者</Text>
          </Card>

          <Card
            title="引用仓库"
            index={5}
            height={cardHeight}
            arrow
            onPress={() => {
              openSubPage('refs')
            }}
          >
            <Text size={14}>查看引用仓库</Text>
          </Card>

          {communityGroup ? (
            <Card
              title={communityGroup.label ?? '交流群'}
              index={6}
              height={cardHeight}
              onPress={handleCopyCommunityGroup}
            >
              <Text size={14} color={theme['c-primary-font']}>
                点击复制群号
              </Text>
            </Card>
          ) : null}
        </>
      )}

      <Dialog ref={updateRef} title="更新" width="80%">
        <View style={{ paddingBottom: s(12) }}>
          <ActionRow
            first
            label={t('setting_version_auto_check_update')}
            onPress={() => {
              handleAutoCheckUpdateChange(!autoCheckUpdate)
            }}
            right={<Switch value={autoCheckUpdate} onChange={handleAutoCheckUpdateChange} />}
          />
          <ActionRow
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
