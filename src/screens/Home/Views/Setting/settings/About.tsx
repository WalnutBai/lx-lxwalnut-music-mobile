import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Image, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import Clipboard from '@react-native-clipboard/clipboard'

import Dialog, { type DialogType } from '@/components/common/Dialog'
import { EnterBlock } from '@/components/common/EnterAnim'
import { Icon } from '@/components/common/Icon'
import Modal, { type ModalType } from '@/components/common/Modal'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useSettingValue } from '@/store/setting/hook'
import { useVersionInfo } from '@/store/version/hook'
import { useAboutConfig } from '@/core/aboutConfig'
import { setSettingDetailTitle, updateSetting } from '@/core/common'
import { checkUpdate, showModal as showVersionModal } from '@/core/version'
import { openAnnouncement } from '@/core/announcement'
import { showPactModal } from '@/navigation'
import { openUrl, toast } from '@/utils/tools'
import { buildInfo } from '@/config/buildInfo'
import { setHeaderActions } from '@/screens/Home/Vertical/headerActions'
import { useAk, AkSwitch } from '@/screens/Home/Views/Setting/prts'
import AboutCard from '../components/AboutCard'
import Section from '../components/Section'

const HEADER_ACTIONS_NAV_ID = 'nav_setting'
const DETAIL_TITLE = '应用信息'

const APP_NAME = 'LX-X MUSIC'
const HERO_NO = 'NO.006 / APPLICATION'
const FOOT_MARK = 'A-06 / TERMINAL'
const REPO_LABEL = 'github.com/WalnutBai/lx-lxwalnut-music-mobile'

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
  { name: 'LX Music', author: 'lyswhut', license: 'Apache-2.0', url: UPSTREAM_REPO },
  { name: 'LX-N MUSIC', author: 'souvenp', license: 'Apache-2.0', url: ORIGINAL_REPO },
  { name: 'MusicFree', author: 'Toskysun', license: 'AGPL-3.0', url: REFERENCE_REPO },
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

const REF_LICENSES = ['Apache-2.0', 'AGPL-3.0', 'MIT']
const REF_LICENSE_TEXT = REF_LICENSES.join(' / ')

const LOGO_BARS = [
  { height: 18, opacity: 0.45 },
  { height: 38, opacity: 0.85 },
  { height: 26, opacity: 0.65 },
  { height: 50, opacity: 1 },
]

const HAIRLINE = StyleSheet.hairlineWidth
const MONO_FAMILY = Platform.select({ android: 'monospace', ios: 'Menlo', default: 'monospace' })

const formatBuildTime = (value: string) => (value ? value.slice(0, 16).replace('T', ' ') : '-')

const shortenCommit = (value: string) => (value ? value.slice(0, 8) : '-')

type SubPage = 'contributors' | 'refs' | null

interface KvRowData {
  label: string
  value: string
  accent?: boolean
}

const Chev = memo(() => {
  const { ak, s } = useAk()
  return (
    <View
      style={{
        width: s(7),
        height: s(7),
        borderTopWidth: s(1),
        borderRightWidth: s(1),
        borderColor: ak.fgSubtle,
        transform: [{ rotate: '45deg' }],
        marginRight: s(2),
      }}
    />
  )
})

const LogoMark = memo(() => {
  const { ak, s } = useAk()
  const size = s(88)
  return (
    <View style={{ width: size, height: size }}>
      <View
        style={{
          flex: 1,
          flexDirection: 'row',
          alignItems: 'flex-end',
          justifyContent: 'center',
          gap: s(7),
          paddingBottom: s(20),
          borderWidth: HAIRLINE,
          borderColor: ak.borderStrong,
          backgroundColor: ak.accentSubtle,
        }}
      >
        {LOGO_BARS.map((bar) => (
          <View
            key={bar.height}
            style={{
              width: s(6),
              height: s(bar.height),
              backgroundColor: ak.accent,
              opacity: bar.opacity,
            }}
          />
        ))}
      </View>
      <View
        style={{
          position: 'absolute',
          left: s(18),
          right: s(18),
          bottom: s(18),
          height: HAIRLINE,
          backgroundColor: ak.borderStrong,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: -s(5),
          top: -s(5),
          width: s(14),
          height: s(14),
          borderLeftWidth: s(2),
          borderTopWidth: s(2),
          borderColor: ak.accent,
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: -s(5),
          bottom: -s(5),
          width: s(14),
          height: s(14),
          borderRightWidth: s(2),
          borderBottomWidth: s(2),
          borderColor: ak.accent,
        }}
      />
      <View
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          width: 0,
          height: 0,
          borderTopWidth: s(10),
          borderLeftWidth: s(10),
          borderTopColor: ak.accent,
          borderLeftColor: 'transparent',
        }}
      />
    </View>
  )
})

const KvTable = memo(({ rows }: { rows: KvRowData[] }) => {
  const { ak, s } = useAk()
  return (
    <View>
      {rows.map((row, index) => (
        <View
          key={row.label}
          style={{
            flexDirection: 'row',
            borderBottomWidth: index === rows.length - 1 ? 0 : HAIRLINE,
            borderBottomColor: ak.borderSubtle,
          }}
        >
          <View
            style={{
              width: s(92),
              justifyContent: 'center',
              paddingLeft: s(12),
              paddingVertical: s(7),
            }}
          >
            <Text size={12} color={ak.fgMuted} numberOfLines={1} style={{ fontWeight: '600' }}>
              {row.label}
            </Text>
          </View>
          <View
            style={{
              flex: 1,
              justifyContent: 'center',
              paddingHorizontal: s(12),
              paddingVertical: s(7),
              borderLeftWidth: HAIRLINE,
              borderLeftColor: ak.borderSubtle,
            }}
          >
            <Text
              size={12}
              color={row.accent ? ak.accent : ak.fgSecondary}
              numberOfLines={1}
              style={[
                { fontFamily: MONO_FAMILY, letterSpacing: s(12) * 0.03 },
                row.accent ? { fontWeight: '700', letterSpacing: s(12) * 0.08 } : null,
              ]}
            >
              {row.value}
            </Text>
          </View>
        </View>
      ))}
    </View>
  )
})

const Hero = memo(({ version }: { version: string }) => {
  const { ak, s } = useAk()
  const t = useI18n()
  return (
    <View
      style={{
        borderWidth: HAIRLINE,
        borderColor: ak.border,
        borderLeftWidth: s(2),
        borderLeftColor: ak.accent,
        backgroundColor: ak.tile,
        marginBottom: s(14),
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: s(16),
          paddingVertical: s(14),
          paddingHorizontal: s(14),
        }}
      >
        <LogoMark />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            size={9.5}
            color={ak.accent}
            numberOfLines={1}
            style={{
              fontFamily: MONO_FAMILY,
              fontWeight: '700',
              letterSpacing: s(9.5) * 0.18,
            }}
          >
            {HERO_NO}
          </Text>
          <Text
            size={30}
            color={ak.fg}
            numberOfLines={1}
            style={{ fontFamily: MONO_FAMILY, fontWeight: '800', marginTop: s(9) }}
          >
            {version}
          </Text>
          <Text
            size={10}
            color={ak.fgMuted}
            numberOfLines={1}
            style={{ fontFamily: MONO_FAMILY, marginTop: s(7) }}
          >
            BUILD {String(buildInfo.versionCode)} · {shortenCommit(buildInfo.gitCommit)}
          </Text>
          <Text
            size={10.5}
            color={ak.fgSecondary}
            numberOfLines={1}
            style={{ marginTop: s(8) }}
          >
            {APP_NAME}
          </Text>
        </View>
      </View>

    </View>
  )
})

const HeaderChip = memo(
  ({ label, icon, onPress }: { label: string; icon: string; onPress: () => void }) => {
    const { ak, s } = useAk()
    return (
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={{
          height: s(26),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(8),
          borderWidth: HAIRLINE,
          borderColor: ak.border,
          backgroundColor: ak.tile,
        }}
      >
        <Icon name={icon} rawSize={s(12)} color={ak.accent} />
        <Text size={11} color={ak.fgSecondary} numberOfLines={1} style={{ marginLeft: s(4) }}>
          {label}
        </Text>
      </TouchableOpacity>
    )
  }
)

export default memo(() => {
  const { ak, s } = useAk()
  const t = useI18n()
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
    setSettingDetailTitle(
      page === 'contributors' ? t('setting_about_contributors') : t('setting_about_refs')
    )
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
        ? `v${versionInfo.newVersion.version}`
        : undefined

  const kvRows = useMemo<KvRowData[]>(
    () => [
      { label: t('setting_about_version'), value: version, accent: true },
      { label: t('setting_about_build'), value: String(buildInfo.versionCode) },
      { label: t('setting_about_build_time'), value: formatBuildTime(buildInfo.buildTime) },
      { label: t('setting_about_commit'), value: shortenCommit(buildInfo.gitCommit) },
      {
        label: t('setting_about_platform'),
        value: `${Platform.OS === 'android' ? 'Android' : 'iOS'} · API ${Platform.Version}`,
      },
      { label: t('setting_about_license'), value: 'Apache-2.0' },
    ],
    [t, version]
  )

  const headerEntries = useMemo(
    () => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(5) }}>
        <HeaderChip
          label={t('version_btn_announcement')}
          icon="comment"
          onPress={() => {
            void handleOpenAnnouncement()
          }}
        />
        <HeaderChip
          label={t('setting_about_update')}
          icon="available_updates"
          onPress={() => updateRef.current?.setVisible(true)}
        />
        {showSponsor ? (
          <HeaderChip
            label={t('setting_about_sponsor')}
            icon="love"
            onPress={() => sponsorRef.current?.setVisible(true)}
          />
        ) : null}
      </View>
    ),
    [s, showSponsor, t, handleOpenAnnouncement]
  )

  useEffect(() => {
    setHeaderActions(HEADER_ACTIONS_NAV_ID, headerEntries)
    return () => setHeaderActions(HEADER_ACTIONS_NAV_ID, null)
  }, [headerEntries])

  return (
    <>
      {subPage === null ? (
        <>
          <EnterBlock>
            <Hero version={version} />
          </EnterBlock>

          <EnterBlock>
            <Section title={t('setting_about_dossier')} titleEn="DOSSIER" index="01" count={kvRows.length} sectionId="setting_about_dossier">
              <KvTable rows={kvRows} />
            </Section>
          </EnterBlock>

          <EnterBlock>
            <Section title={t('setting_version')} titleEn="UPDATE" index="02" count={3} sectionId="setting_about_update">
              <AboutCard
                label={t('setting_version_auto_check_update')}
                right={<AkSwitch value={autoCheckUpdate} onChange={handleAutoCheckUpdateChange} />}
              />
              <AboutCard
                label={t('version_btn_check_update')}
                desc={isCheckingUpdate ? t('setting_about_checking') : updateDesc}
                disabled={isCheckingUpdate}
                right={<Chev />}
                onPress={() => {
                  void handleCheckUpdate()
                }}
              />
              <AboutCard
                label={t('setting_version_show_ver_modal')}
                right={<Chev />}
                onPress={() => updateRef.current?.setVisible(true)}
              />
            </Section>
          </EnterBlock>

          <EnterBlock>
            <Section title={t('setting_about_project')} titleEn="PROJECT" index="03" count={communityGroup ? 4 : 3} sectionId="setting_about_project">
              <AboutCard
                label={t('setting_about_repo')}
                desc={REPO_LABEL}
                right={<Chev />}
                onPress={() => {
                  void openUrl(REPO)
                }}
              />
              <AboutCard
                label={t('setting_about_contributors')}
                desc={CONTRIBUTORS.map((item) => item.name).join(' · ')}
                right={<Chev />}
                onPress={() => openSubPage('contributors')}
              />
              <AboutCard
                label={t('setting_about_refs')}
                desc={[
                  t('setting_about_refs_count', { count: REF_REPOS.length }),
                  REF_LICENSE_TEXT,
                ].join(' · ')}
                right={<Chev />}
                onPress={() => openSubPage('refs')}
              />
              {communityGroup ? (
                <AboutCard
                  label={communityGroup.label ?? t('setting_about_community')}
                  desc={t('setting_about_copy_group')}
                  right={<Chev />}
                  onPress={handleCopyCommunityGroup}
                />
              ) : null}
            </Section>
          </EnterBlock>

          <EnterBlock>
            <Section title={t('setting_about_protocol')} titleEn="PROTOCOL" index="04" count={2} sectionId="setting_about_protocol">
              <AboutCard
                label={t('setting_about_pact')}
                desc={t('setting_about_pact_desc')}
                right={<Chev />}
                onPress={handleOpenPact}
              />
              <AboutCard
                label={t('setting_about_disclaimer')}
                desc={t('setting_about_disclaimer_desc')}
                right={<Chev />}
                onPress={handleOpenDisclaimer}
              />
            </Section>
          </EnterBlock>

          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: s(2) }}>
            <View style={{ flex: 1, height: HAIRLINE, backgroundColor: ak.border }} />
            <Text
              size={9}
              color={ak.fgSubtle}
              style={{
                marginLeft: s(8),
                fontFamily: MONO_FAMILY,
                letterSpacing: s(9) * 0.2,
              }}
            >
              {FOOT_MARK}
            </Text>
          </View>
        </>
      ) : null}

      {subPage === 'contributors' ? (
        <EnterBlock>
          <Section
            title={t('setting_about_contributors')}
            titleEn="CONTRIBUTORS"
            index="05"
            count={CONTRIBUTORS.length}
            sectionId="setting_about_contributors"
          >
            {CONTRIBUTORS.map((item, index) => (
              <AboutCard
                key={item.handle}
                label={item.name}
                desc={item.handle}
                right={<Chev />}
                onPress={() => {
                  void openUrl(`https://github.com/${item.handle.replace('@', '')}`)
                }}
              />
            ))}
          </Section>
        </EnterBlock>
      ) : null}

      {subPage === 'refs' ? (
        <EnterBlock>
          <Section
            title={t('setting_about_refs')}
            titleEn="REFS"
            index="06"
            count={REF_REPOS.length}
            sectionId="setting_about_refs"
          >
            {REF_REPOS.map((item, index) => (
              <AboutCard
                key={item.url}
                label={item.name}
                desc={`${item.author} | ${item.license}`}
                right={<Chev />}
                onPress={() => {
                  void openUrl(item.url)
                }}
              />
            ))}
          </Section>
        </EnterBlock>
      ) : null}

      <Dialog ref={updateRef} title={t('setting_about_update')} width="80%">
        <View style={{ paddingBottom: s(12) }}>
          <AboutCard
            label={t('setting_version_auto_check_update')}
            right={<AkSwitch value={autoCheckUpdate} onChange={handleAutoCheckUpdateChange} />}
          />
          <AboutCard
            label={t('version_btn_check_update')}
            desc={isCheckingUpdate ? t('setting_about_checking') : updateDesc}
            disabled={isCheckingUpdate}
            right={<Chev />}
            onPress={() => {
              closeUpdateDialogThen(handleCheckUpdate)
            }}
          />
          <AboutCard
            label={t('setting_version_show_ver_modal')}
            right={<Chev />}
            onPress={() => {
              closeUpdateDialogThen(handleOpenVersionModal)
            }}
          />
        </View>
      </Dialog>

      <Dialog ref={disclaimerRef} title={t('setting_about_disclaimer')} width="86%">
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
              { borderRadius: 0, padding: s(18), backgroundColor: ak.tile, borderColor: ak.border },
            ]}
          >
            <Text size={16} color={ak.fg} style={{ fontWeight: '600', textAlign: 'center' }}>
              {t('setting_about_sponsor')}
            </Text>
            <Text
              size={13}
              color={ak.fgMuted}
              style={{ textAlign: 'center', marginTop: s(8), lineHeight: s(20) }}
            >
              {t('setting_about_sponsor_tip', { name: 'LX-X Music' })}
            </Text>
            <Image
              source={require('@/resources/images/sponsor-code.png')}
              style={{ width: s(220), height: s(220), alignSelf: 'center', marginTop: s(10) }}
              resizeMode="contain"
              accessibilityLabel={t('setting_about_sponsor')}
            />
            <TouchableOpacity
              style={[
                styles.sponsorClose,
                {
                  marginTop: s(10),
                  paddingHorizontal: s(24),
                  paddingVertical: s(8),
                  borderRadius: 0,
                  backgroundColor: ak.accent,
                },
              ]}
              onPress={() => {
                sponsorRef.current?.setVisible(false)
              }}
              activeOpacity={0.7}
            >
              <Text size={14} color={ak.accentFg}>
                {t('close')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  )
})

const styles = StyleSheet.create({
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
