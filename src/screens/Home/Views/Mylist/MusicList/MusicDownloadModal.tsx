import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import { ScrollView, View } from 'react-native'

import Text from '@/components/common/Text'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import PanelHeader from '@/screens/PlayDetail/components/SettingPopup/components/PanelHeader'
import Section from '@/screens/Home/Views/Setting/components/Section'
import AkRow from '@/screens/Home/Views/Setting/prts/AkRow'
import AkCheck from '@/screens/Home/Views/Setting/prts/AkCheck'
import AkButton from '@/screens/Home/Views/Setting/prts/AkButton'
import AkGrid from '@/screens/Home/Views/Setting/prts/AkGrid'
import AkGridCell from '@/screens/Home/Views/Setting/prts/AkGridCell'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import useBottomInset from '@/hooks/useBottomInset'
import { useI18n } from '@/lang'
import type { Message } from '@/lang'
import { getValidOneDriveAuth } from '@/core/oneDrive/auth'
import { addTask as addDownloadTask } from '@/core/download'
import { QUALITY_RANK } from '@/core/music/utils'
import { fetchAndApplyDetailedQuality } from '@/utils/musicSdk/wy/musicDetail.js'
import { fetchAndApplyDetailedQuality as fetchQsDetailedQuality } from '@/utils/musicSdk/qs/musicDetail.js'
import { getLastSelectQuality, saveLastSelectQuality } from '@/utils/data'
import { toast } from '@/utils/tools'

export interface SelectInfo {
  musicInfo: LX.Music.MusicInfo
  selectedList: LX.Music.MusicInfo[]
  index: number
  listId: string
  single: boolean
}

const initSelectInfo = {}
const DOWNLOAD_QUALITY_ORDER = [...QUALITY_RANK].reverse()

type SheetTarget = 'local' | 'onedrive' | 'webdav' | 'wycloud'

type QualityId = LX.Quality | '192k'

const QUALITY_LABEL_KEY: Partial<Record<QualityId, keyof Message>> = {
  master: 'master',
  atmos_plus: 'atmos_plus',
  atmos: 'atmos',
  hires: 'hires',
  flac: 'flac',
  '320k': '320k',
  '128k': '128k',
}

const QUALITY_LABEL_EN: Partial<Record<QualityId, string>> = {
  master: 'Master',
  atmos_plus: 'Atmos2.0',
  atmos: 'Atmos',
  hires: 'Hi-Res',
  flac: 'FLAC',
  '320k': '320K',
  '192k': '192k',
  '128k': '128k',
}

const TARGET_META: Record<SheetTarget, { label: string; labelEn: string }> = {
  local: { label: '本地', labelEn: 'local' },
  onedrive: { label: 'OneDrive', labelEn: 'onedrive' },
  webdav: { label: 'WebDAV', labelEn: 'webdav' },
  wycloud: { label: '网易云盘', labelEn: 'wy' },
}

interface MusicOption {
  id: QualityId
  size?: string | null
}

interface QualityEntry {
  type: QualityId
  size?: string | null
}

interface MusicDownloadModalProps {
  onDownloadInfo: (info: LX.Music.MusicInfo) => void
}

export interface MusicDownloadModalType {
  show: (info: LX.Music.MusicInfo) => void
}

function MusicDownloadModal(_props: MusicDownloadModalProps, ref: Ref<MusicDownloadModalType>) {
  const { ak, s } = useAk()
  const theme = useTheme()
  const t = useI18n()
  const bottomInset = useBottomInset()
  const { height: windowHeight } = useWindowSize()
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const selectedInfo = useRef<LX.Music.MusicInfo>(initSelectInfo as LX.Music.MusicInfo)
  const selectedQualityRef = useRef<QualityId>('128k')
  const hasUserSelectedQuality = useRef(false)

  const [selectedQuality, setSelectedQuality] = useState<QualityId>('128k')
  const [selectedTarget, setSelectedTarget] = useState<SheetTarget>('local')
  const [playQualityList, setPlayQualityList] = useState<MusicOption[]>([])
  const [visible, setVisible] = useState(false)
  const [track, setTrack] = useState({ name: '', singer: '', source: '' })

  const showOneDriveDownload = useSettingValue('menu.downloadOneDrive')
  const showWebDavDownload = useSettingValue('menu.downloadWebDav')
  const showWyCloudDownload = useSettingValue('menu.downloadWyCloud')
  const wyCookie = useSettingValue('common.wy_cookie')

  const selectQuality = useCallback((quality: QualityId) => {
    selectedQualityRef.current = quality
    setSelectedQuality(quality)
  }, [])

  useEffect(() => {
    if (!visible || !playQualityList.length) return

    const applyLastQuality = async () => {
      const source = selectedInfo.current.source as string
      if (source === 'bilibili') {
        const quality192k = playQualityList.find((q) => q.id === ('192k' as QualityId))
        if (quality192k && !hasUserSelectedQuality.current) selectQuality('192k')
        return
      }

      const lastQuality = await getLastSelectQuality()
      if (hasUserSelectedQuality.current) return
      const qualityExists = playQualityList.some((q) => q.id === lastQuality)
      selectQuality(qualityExists ? lastQuality : playQualityList[0].id)
    }

    void applyLastQuality()
  }, [visible, playQualityList, selectQuality])

  const calcQualitys = useCallback((musicInfo: LX.Music.MusicInfo) => {
    const qualitys: QualityEntry[] =
      (musicInfo.meta as { qualitys?: QualityEntry[] } | undefined)?.qualitys ?? []
    setPlayQualityList(
      DOWNLOAD_QUALITY_ORDER.flatMap((id) => {
        const option = qualitys.find((item) => item.type === id)
        return option ? [{ id: option.type, size: option.size }] : []
      })
    )
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      async show(info) {
        hasUserSelectedQuality.current = false
        selectedInfo.current = info
        setTrack({ name: info.name, singer: info.singer, source: info.source ?? '' })
        calcQualitys(info)
        setVisible(true)
        sheetRef.current?.setVisible(true)

        if (info.source === 'wy' && !info.meta._full) {
          const detailedInfo = await fetchAndApplyDetailedQuality(
            info as LX.Music.MusicInfoOnline,
            0,
            true
          )

          if (detailedInfo.meta._full) {
            selectedInfo.current = detailedInfo
            calcQualitys(detailedInfo)
          }
        } else if ((info.source as string) === 'qs') {
          const detailedInfo = await fetchQsDetailedQuality(info as LX.Music.MusicInfoOnline)
          if (detailedInfo !== info) {
            selectedInfo.current = detailedInfo
            calcQualitys(detailedInfo)
          }
        }
      },
    }),
    [calcQualitys]
  )

  const close = useCallback(() => {
    sheetRef.current?.setVisible(false)
    setVisible(false)
  }, [])

  const targets = useMemo(() => {
    const list: SheetTarget[] = ['local']
    if (showOneDriveDownload) list.push('onedrive')
    if (showWebDavDownload) list.push('webdav')
    if (showWyCloudDownload && wyCookie) list.push('wycloud')
    return list
  }, [showOneDriveDownload, showWebDavDownload, showWyCloudDownload, wyCookie])

  const activeOption = playQualityList.find((item) => item.id === selectedQuality)
  const pickLabel = `${activeOption?.id ?? selectedQuality} · ${activeOption?.size ?? '--'}`

  const qualityLabel = (id: QualityId) => {
    const key = QUALITY_LABEL_KEY[id]
    return key ? t(key) : id.toUpperCase()
  }

  const handleSelectQuality = useCallback(
    (id: QualityId) => {
      hasUserSelectedQuality.current = true
      selectQuality(id)
    },
    [selectQuality]
  )

  const handleDownloadMusic = useCallback(async () => {
    const target: SheetTarget =
      selectedTarget === 'webdav'
        ? 'webdav'
        : selectedTarget === 'wycloud'
          ? 'wycloud'
          : showOneDriveDownload && selectedTarget === 'onedrive'
            ? 'onedrive'
            : 'local'
    if (target === 'onedrive') {
      try {
        await getValidOneDriveAuth()
      } catch (error: any) {
        toast(
          `OneDrive 未登录或授权已过期，请重新登录：${error.message ?? String(error)}`,
          'long'
        )
        return
      }
    }
    if (target === 'wycloud' && !wyCookie) {
      toast('未设置网易云 Cookie，请先登录网易云音乐', 'long')
      return
    }
    const quality = selectedQualityRef.current
    void saveLastSelectQuality(quality as LX.Quality)
    close()
    addDownloadTask(selectedInfo.current, quality as LX.Quality, false, target)
    setTimeout(() => {
      selectQuality((selectedInfo.current.source as string) === 'bilibili' ? '192k' : '128k')
      setSelectedTarget('local')
    }, 300)
  }, [selectedTarget, showOneDriveDownload, wyCookie, close, selectQuality])

  const panelHeight = useMemo(() => {
    const section = s(62)
    const row = s(48)
    const quality = section + playQualityList.length * row + s(11)
    const target = section + Math.ceil(targets.length / 2) * row + s(11)
    const chrome = s(16 + 56 + 48 + 58) + bottomInset
    return Math.min(Math.floor((windowHeight || 800) * 0.9), chrome + quality + target)
  }, [s, windowHeight, playQualityList.length, targets.length, bottomInset])

  const sourceLabel = track.source ? track.source.toUpperCase() : ''

  return (
    <AnimatedSlideUpPanel
      ref={sheetRef}
      height={panelHeight}
      inline
      onHide={() => {
        setVisible(false)
      }}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <View
          accessibilityLabel="下载弹窗"
          style={{
            flex: 1,
            overflow: 'hidden',
            borderTopLeftRadius: s(16),
            borderTopRightRadius: s(16),
            borderTopWidth: 1,
            borderTopColor: ak.accentMuted,
            backgroundColor: theme['c-root-background'],
          }}
        >
          <PanelSheetBackground />
          <PanelHandle onDragClose={close} />
          <PanelHeader title="下载" subtitle="download" onClose={close} />

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(14),
              paddingVertical: s(9),
              borderBottomWidth: 1,
              borderBottomColor: ak.borderSubtle,
            }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
              <Text size={15} color={ak.fg} numberOfLines={1} style={{ fontWeight: '700' }}>
                {track.name}
              </Text>
              <Text size={10} color={ak.fgMuted} numberOfLines={1} style={{ marginTop: s(3) }}>
                {track.singer}
              </Text>
            </View>
            {sourceLabel ? (
              <Text
                size={8}
                color={ak.fgSubtle}
                numberOfLines={1}
                style={{
                  marginLeft: s(8),
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(8) * 0.16,
                  textTransform: 'uppercase',
                }}
              >
                {sourceLabel}
              </Text>
            ) : null}
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingHorizontal: s(14),
              paddingTop: s(9),
              paddingBottom: s(14),
            }}
            showsVerticalScrollIndicator={false}
          >
            <Section
              title="音质"
              titleEn="quality"
              index="01"
              count={playQualityList.length}
              sectionId="download_music_quality"
            >
              {playQualityList.map((item, index) => {
                const active = selectedQuality === item.id
                return (
                  <AkRow
                    key={item.id}
                    label={qualityLabel(item.id)}
                    labelEn={QUALITY_LABEL_EN[item.id]}
                    active={active}
                    last={index === playQualityList.length - 1}
                    indent={14}
                    onPress={() => {
                      handleSelectQuality(item.id)
                    }}
                    right={
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text
                          size={11}
                          color={active ? ak.accent : ak.fgMuted}
                          numberOfLines={1}
                          style={{
                            marginRight: s(10),
                            fontFamily: 'monospace',
                            letterSpacing: s(11) * 0.02,
                          }}
                        >
                          {item.size ?? '--'}
                        </Text>
                        <AkCheck
                          value={active}
                          onChange={() => {
                            handleSelectQuality(item.id)
                          }}
                        />
                      </View>
                    }
                  />
                )
              })}
            </Section>

            <Section
              title="下载到"
              titleEn="target"
              index="02"
              count={targets.length}
              sectionId="download_music_target"
            >
              <AkGrid>
                {targets.map((id) => (
                  <AkGridCell
                    key={id}
                    label={TARGET_META[id].label}
                    labelEn={TARGET_META[id].labelEn}
                    active={selectedTarget === id}
                    onPress={() => {
                      setSelectedTarget(id)
                    }}
                    right={
                      <AkCheck
                        value={selectedTarget === id}
                        onChange={() => {
                          setSelectedTarget(id)
                        }}
                      />
                    }
                  />
                ))}
              </AkGrid>
            </Section>
          </ScrollView>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(12),
              paddingTop: s(10),
              paddingBottom: s(10) + bottomInset,
              borderTopWidth: 1,
              borderTopColor: ak.border,
            }}
          >
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, marginRight: s(8) }}>
              <AkButton variant="default" stretch onPress={close}>
                取消
              </AkButton>
            </View>
            <View style={{ flexGrow: 2, flexShrink: 1, flexBasis: 0 }}>
              <AkButton
                variant="primary"
                stretch
                onPress={() => {
                  void handleDownloadMusic()
                }}
              >
                下载
              </AkButton>
            </View>
          </View>
        </View>
      </View>
    </AnimatedSlideUpPanel>
  )
}

export default forwardRef(MusicDownloadModal)
