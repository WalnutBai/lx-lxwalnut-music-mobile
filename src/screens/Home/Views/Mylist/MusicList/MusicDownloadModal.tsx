import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import Text from '@/components/common/Text'
import Image from '@/components/common/Image'
import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import PanelHandle from '@/components/common/PanelHandle'
import PanelSheetBackground from '@/components/common/PanelSheetBackground'
import PanelHeader from '@/screens/PlayDetail/components/SettingPopup/components/PanelHeader'
import { useAk } from '@/screens/Home/Views/Setting/prts/useAk'
import { useSettingValue } from '@/store/setting/hook'
import { useWindowSize } from '@/utils/hooks'
import { getPageScaleSoft } from '@/utils/pixelRatio'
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

const Slab = memo(
  ({
    index,
    label,
    labelEn,
    right,
    s,
  }: {
    index: string
    label: string
    labelEn: string
    right?: string
    s: (v: number) => number
  }) => {
    const { ak } = useAk()

    return (
      <View
        style={{
          height: s(26),
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: s(10),
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: ak.border,
          backgroundColor: ak.surface2,
        }}
      >
        <Text
          size={9}
          color={ak.accent}
          style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(9) * 0.1 }}
        >
          {index}
        </Text>
        <Text
          size={11.5}
          color={ak.fg}
          numberOfLines={1}
          style={{ fontWeight: '800', marginLeft: s(7) }}
        >
          {label}
        </Text>
        <Text
          size={8}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            marginLeft: s(7),
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(8) * 0.16,
            textTransform: 'uppercase',
          }}
        >
          {labelEn}
        </Text>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
        {right ? (
          <Text
            size={8}
            color={ak.fgSubtle}
            numberOfLines={1}
            style={{ fontFamily: 'monospace', fontWeight: '700', letterSpacing: s(8) * 0.12 }}
          >
            {right}
          </Text>
        ) : null}
      </View>
    )
  }
)

const GridCell = memo(
  ({
    label,
    labelEn,
    sizeText,
    active,
    onPress,
    s,
  }: {
    label: string
    labelEn: string
    sizeText?: string
    active: boolean
    onPress: () => void
    s: (v: number) => number
  }) => {
    const { ak } = useAk()

    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="radio"
        accessibilityState={{ checked: active }}
        accessibilityLabel={label}
        style={({ pressed }) => ({
          width: '50%',
          height: s(48),
          justifyContent: 'center',
          paddingLeft: s(11),
          paddingRight: s(9),
          borderRightWidth: StyleSheet.hairlineWidth,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderColor: ak.border,
          backgroundColor: active
            ? ak.surface2
            : pressed
              ? ak.accentSubtle
              : 'transparent',
        })}
      >
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: s(2),
            backgroundColor: active ? ak.accent : 'transparent',
          }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text
            size={13}
            color={active ? ak.fg : ak.fgSecondary}
            numberOfLines={1}
            style={{ fontWeight: '700', flexGrow: 1, flexShrink: 1, flexBasis: 0 }}
          >
            {label}
          </Text>
          {sizeText ? (
            <Text
              size={9.5}
              color={active ? ak.accent : ak.fgMuted}
              numberOfLines={1}
              style={{
                marginLeft: s(6),
                fontFamily: 'monospace',
                letterSpacing: s(9.5) * 0.02,
              }}
            >
              {sizeText}
            </Text>
          ) : null}
        </View>
        <Text
          size={8.5}
          color={ak.fgSubtle}
          numberOfLines={1}
          style={{
            marginTop: s(3),
            fontFamily: 'monospace',
            fontWeight: '700',
            letterSpacing: s(8.5) * 0.12,
            textTransform: 'uppercase',
          }}
        >
          {labelEn}
        </Text>
      </Pressable>
    )
  }
)

const SpareCell = memo(({ s }: { s: (v: number) => number }) => {
  const { ak } = useAk()

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        width: '50%',
        height: s(48),
        borderRightWidth: StyleSheet.hairlineWidth,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: ak.border,
        backgroundColor: ak.accentSubtle,
      }}
    />
  )
})

function MusicDownloadModal(_props: MusicDownloadModalProps, ref: Ref<MusicDownloadModalType>) {
  const { ak } = useAk()
  const { width: windowWidth, height: windowHeight } = useWindowSize()
  const s = useCallback(
    (v: number) => Math.round(v * getPageScaleSoft(windowWidth || 360)),
    [windowWidth]
  )
  const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
  const selectedInfo = useRef<LX.Music.MusicInfo>(initSelectInfo as LX.Music.MusicInfo)
  const selectedQualityRef = useRef<QualityId>('128k')
  const hasUserSelectedQuality = useRef(false)

  const [selectedQuality, setSelectedQuality] = useState<QualityId>('128k')
  const [selectedTarget, setSelectedTarget] = useState<SheetTarget>('local')
  const [playQualityList, setPlayQualityList] = useState<MusicOption[]>([])
  const [visible, setVisible] = useState(false)
  const [coverError, setCoverError] = useState(false)
  const [track, setTrack] = useState({ name: '', singer: '', source: '', cover: '' })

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
        const cover = (info.meta as { picUrl?: string } | undefined)?.picUrl ?? ''
        hasUserSelectedQuality.current = false
        selectedInfo.current = info
        setCoverError(false)
        setTrack({ name: info.name, singer: info.singer, source: info.source ?? '', cover })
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
  const qualityLabel = (id: QualityId) => QUALITY_LABEL_EN[id] ?? id.toUpperCase()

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
    const row = s(48)
    const qualityRows = Math.ceil(playQualityList.length / 2)
    const targetRows = Math.ceil(targets.length / 2)
    const chrome = s(16 + 56 + 60 + 30)
    const body = s(26) + qualityRows * row + s(26) + targetRows * row
    return Math.min(Math.floor((windowHeight || 800) * 0.9), chrome + body + s(48))
  }, [s, windowHeight, playQualityList.length, targets.length])

  const sourceLabel = track.source ? track.source.toUpperCase() : ''
  const coverInitial = track.name ? track.name.trim().charAt(0) : '♪'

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
            backgroundColor: ak.tile,
          }}
        >
          <PanelSheetBackground />
          <PanelHandle onDragClose={close} />
          <PanelHeader title="下载" subtitle="download" onClose={close} />

          <View
            style={{
              height: s(60),
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(12),
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: ak.border,
            }}
          >
            <View
              style={{
                width: s(44),
                height: s(44),
                marginRight: s(10),
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: ak.border,
                backgroundColor: ak.surface2,
              }}
            >
              {track.cover && !coverError ? (
                <Image
                  url={track.cover}
                  style={{ width: '100%', height: '100%' }}
                  onError={() => {
                    setCoverError(true)
                  }}
                />
              ) : (
                <Text
                  size={13}
                  color={ak.fgMuted}
                  numberOfLines={1}
                  style={{ fontFamily: 'monospace', fontWeight: '700' }}
                >
                  {coverInitial}
                </Text>
              )}
            </View>

            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }}>
              <Text
                size={14}
                color={ak.fg}
                numberOfLines={1}
                style={{ fontWeight: '700', lineHeight: s(17) }}
              >
                {track.name}
              </Text>
              <Text
                size={11}
                color={ak.fgMuted}
                numberOfLines={1}
                style={{ marginTop: s(4) }}
              >
                {track.singer}
              </Text>
            </View>

            {sourceLabel ? (
              <View
                style={{
                  marginLeft: s(8),
                  paddingHorizontal: s(5),
                  paddingVertical: s(3),
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: ak.accent,
                }}
              >
                <Text
                  size={8}
                  color={ak.accent}
                  numberOfLines={1}
                  style={{
                    fontFamily: 'monospace',
                    fontWeight: '700',
                    letterSpacing: s(8) * 0.16,
                    textTransform: 'uppercase',
                  }}
                >
                  {sourceLabel}
                </Text>
              </View>
            ) : null}
          </View>

          <View
            style={{
              height: s(30),
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: s(10),
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: ak.border,
              backgroundColor: ak.surface2,
            }}
          >
            <View
              style={{
                width: s(2),
                height: s(12),
                marginRight: s(7),
                backgroundColor: ak.accent,
              }}
            />
            <Text
              size={8}
              color={ak.fgMuted}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.16,
                textTransform: 'uppercase',
              }}
            >
              TARGET
            </Text>
            <Text
              size={8}
              color={ak.fg}
              style={{ marginLeft: s(5), fontFamily: 'monospace', fontWeight: '700' }}
            >
              {String(targets.length).padStart(2, '0')}
            </Text>
            <Text
              size={8}
              color={ak.border}
              style={{ marginHorizontal: s(6), fontFamily: 'monospace' }}
            >
              ·
            </Text>
            <Text
              size={8}
              color={ak.fgMuted}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.16,
                textTransform: 'uppercase',
              }}
            >
              QUALITY
            </Text>
            <Text
              size={8}
              color={ak.fg}
              style={{ marginLeft: s(5), fontFamily: 'monospace', fontWeight: '700' }}
            >
              {String(playQualityList.length).padStart(2, '0')}
            </Text>
            <Text
              size={8}
              color={ak.border}
              style={{ marginHorizontal: s(6), fontFamily: 'monospace' }}
            >
              ·
            </Text>
            <Text
              size={8}
              color={ak.fgMuted}
              style={{
                fontFamily: 'monospace',
                fontWeight: '700',
                letterSpacing: s(8) * 0.16,
                textTransform: 'uppercase',
              }}
            >
              SEL
            </Text>
            <Text
              size={8}
              color={ak.fg}
              numberOfLines={1}
              style={{ marginLeft: s(5), fontFamily: 'monospace', fontWeight: '700' }}
            >
              {qualityLabel(selectedQuality)}
            </Text>
            <Text
              size={8}
              color={ak.fgMuted}
              numberOfLines={1}
              style={{ marginLeft: s(5), fontFamily: 'monospace', fontWeight: '700' }}
            >
              {activeOption?.size ?? '--'}
            </Text>
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0 }} />
            <View style={{ width: s(5), height: s(5), backgroundColor: ak.accent }} />
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 0 }}
            showsVerticalScrollIndicator={false}
          >
            <Slab
              index="01"
              label="音质"
              labelEn="quality"
              right={`${String(playQualityList.length).padStart(2, '0')} 可选`}
              s={s}
            />
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel="选择下载音质"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderLeftColor: ak.border,
              }}
            >
              {playQualityList.map((item) => (
                <GridCell
                  key={item.id}
                  label={qualityLabel(item.id)}
                  labelEn={item.id}
                  sizeText={item.size ?? '--'}
                  active={selectedQuality === item.id}
                  onPress={() => {
                    handleSelectQuality(item.id)
                  }}
                  s={s}
                />
              ))}
              {playQualityList.length % 2 === 1 ? <SpareCell s={s} /> : null}
            </View>

            <Slab
              index="02"
              label="下载到"
              labelEn="target"
              right={`${String(targets.length).padStart(2, '0')} 项`}
              s={s}
            />
            <View
              accessibilityRole="radiogroup"
              accessibilityLabel="选择下载目标"
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                borderLeftWidth: StyleSheet.hairlineWidth,
                borderLeftColor: ak.border,
              }}
            >
              {targets.map((id) => (
                <GridCell
                  key={id}
                  label={TARGET_META[id].label}
                  labelEn={TARGET_META[id].labelEn}
                  active={selectedTarget === id}
                  onPress={() => {
                    setSelectedTarget(id)
                  }}
                  s={s}
                />
              ))}
              {targets.length % 2 === 1 ? <SpareCell s={s} /> : null}
            </View>
          </ScrollView>

          <View
            style={{
              height: s(48),
              flexDirection: 'row',
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: ak.border,
            }}
          >
            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="取消"
              style={({ pressed }) => ({
                flexGrow: 1,
                flexShrink: 1,
                flexBasis: 0,
                alignItems: 'center',
                justifyContent: 'center',
                borderRightWidth: StyleSheet.hairlineWidth,
                borderRightColor: ak.border,
                backgroundColor: pressed ? ak.accentSubtle : 'transparent',
              })}
            >
              <Text size={12.5} color={ak.fgSecondary} numberOfLines={1}>
                取消
              </Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void handleDownloadMusic()
              }}
              accessibilityRole="button"
              accessibilityLabel="下载"
              style={({ pressed }) => ({
                flexGrow: 2,
                flexShrink: 1,
                flexBasis: 0,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: ak.accent,
                opacity: pressed ? 0.88 : 1,
              })}
            >
              <Text
                size={13}
                color={ak.accentFg}
                numberOfLines={1}
                style={{ fontWeight: '700' }}
              >
                下载
              </Text>
              <Text
                size={9}
                color={ak.accentFg}
                numberOfLines={1}
                style={{
                  marginLeft: s(7),
                  fontFamily: 'monospace',
                  fontWeight: '700',
                  letterSpacing: s(9) * 0.1,
                  opacity: 0.85,
                }}
              >
                {activeOption?.size ?? '--'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </AnimatedSlideUpPanel>
  )
}

export default forwardRef(MusicDownloadModal)
