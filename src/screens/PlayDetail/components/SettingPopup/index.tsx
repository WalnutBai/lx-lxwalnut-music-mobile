import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Animated, ImageBackground, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'
import type { ReactNode } from 'react'
import Popup, { type PopupProps, type PopupType } from '@/components/common/Popup'
import { SvgIcon } from '@/components/common/SvgIcon'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import { useTheme } from '@/store/theme/hook'
import { useSettingValue } from '@/store/setting/hook'
import { useBgPic } from '@/store/common/hook'
import { defaultHeaders } from '@/components/common/Image'
import { scaleSizeH, scaleSizeW } from '@/utils/pixelRatio'

import SettingLyricProgress from './settings/SettingLyricProgress'
import SettingPlaybackRate from './settings/SettingPlaybackRate'
import SettingLrcFontSize from './settings/SettingLrcFontSize'
import SettingLrcAlign from './settings/SettingLrcAlign'
import SettingMiniLyricAlign from './settings/SettingMiniLyricAlign'
import SettingCoverSpin from './settings/SettingCoverSpin'
import SettingShowSource from './settings/SettingShowSource'
import SettingShowQuality from './settings/SettingShowQuality'
import SettingShowAlbumName from './settings/SettingShowAlbumName'
import SettingCoverSize from './settings/SettingCoverSize'
import SettingCoverRadius from './settings/SettingCoverRadius'
import SettingMiniLyricFontSize from './settings/SettingMiniLyricFontSize'
import SettingShowPlayerOnLyric from './settings/SettingShowPlayerOnLyric'
import SettingBgStyle from './settings/SettingBgStyle'
import SettingBgFollowGlobal from './settings/SettingBgFollowGlobal'
import SettingBgPicOpacity from './settings/SettingBgPicOpacity'
import SettingBgBlur from './settings/SettingBgBlur'
import GradientBackground from '@/screens/PlayDetail/components/GradientBackground'

export interface SettingPopupProps extends Omit<PopupProps, 'children'> {
  direction: 'vertical' | 'horizontal'
}

export interface SettingPopupType {
  show: () => void
}

type SettingGroupId = 'playback' | 'lyrics' | 'cover' | 'info' | 'background'

const SettingGroup = ({
  title,
  expanded,
  onToggle,
  children,
}: {
  title: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) => {
  const theme = useTheme()
  const rotate = useRef(new Animated.Value(expanded ? 0 : 1)).current

  useEffect(() => {
    Animated.spring(rotate, {
      toValue: expanded ? 0 : 1,
      useNativeDriver: true,
      friction: 7,
      tension: 40,
    }).start()
  }, [expanded, rotate])

  const rotateInterpolate = rotate.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  })

  return (
    <View style={styles.group}>
      <View style={[styles.card, { backgroundColor: theme['c-content-background'] }]}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          activeOpacity={0.7}
          onPress={onToggle}
          style={styles.groupHeader}
        >
          <View style={styles.headerText}>
            <Text style={[styles.groupTitle, { color: theme['c-font'] }]}>{title}</Text>
          </View>
          <Animated.View style={{ transform: [{ rotate: rotateInterpolate }] }}>
            <SvgIcon name="collapse" size={18} color={theme['c-font-label']} />
          </Animated.View>
        </TouchableOpacity>
        {expanded ? <View style={styles.groupContent}>{children}</View> : null}
      </View>
    </View>
  )
}

export default forwardRef<SettingPopupType, SettingPopupProps>(({ direction, ...props }, ref) => {
  const [visible, setVisible] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState<Record<SettingGroupId, boolean>>({
    playback: true,
    lyrics: true,
    cover: true,
    info: true,
    background: true,
  })
  const popupRef = useRef<PopupType>(null)
  const t = useI18n()
  const theme = useTheme()
  const dynamicPic = useBgPic()
  const dynamicBgGlobal = useSettingValue('theme.dynamicBgGlobal')
  const customBgPicPath = useSettingValue('theme.customBgPicPath')
  const pic = customBgPicPath || (dynamicBgGlobal ? dynamicPic : null)
  const picOpacity = useSettingValue('theme.picOpacity')
  const blur = useSettingValue('theme.blur')
  const isLandscape = direction === 'horizontal'
  const themeBg = isLandscape
    ? theme['bg-image-landscape'] || theme['bg-image']
    : theme['bg-image'] || theme['bg-image-landscape']
  const isUserBackground = Boolean(pic) || theme.isCustom
  const bgSource = pic
    ? { uri: pic, headers: defaultHeaders }
    : typeof themeBg === 'string' && themeBg
      ? { uri: themeBg, headers: defaultHeaders }
      : themeBg
  const hasBg = Boolean(bgSource)
  // 与 PageContent 同规则：设置选 gradient 且背景源是 URI（动态封面/自定义主题图）时，
  // 弹窗背景用封面渐变（自带底板与防闪烁淡入），未就绪时露出下方模糊背景兜底
  const bgStyle = useSettingValue('playDetail.bgStyle')
  const gradientEnabled =
    bgStyle === 'gradient' && hasBg && bgSource != null && typeof bgSource === 'object'

  const toggleGroup = useCallback((group: SettingGroupId) => {
    setExpandedGroups((current) => ({ ...current, [group]: !current[group] }))
  }, [])

  useImperativeHandle(
    ref,
    () => ({
      show() {
        if (visible) popupRef.current?.setVisible(true)
        else {
          setVisible(true)
          requestAnimationFrame(() => {
            popupRef.current?.setVisible(true)
          })
        }
      },
    }),
    [visible]
  )

  return visible ? (
    <Popup ref={popupRef} title={t('play_detail_setting_title')} {...props}>
      <View
        style={[
          styles.popupBody,
          { backgroundColor: hasBg ? 'transparent' : theme['c-content-background'] },
        ]}
      >
        {hasBg && bgSource ? (
          <ImageBackground
            style={styles.background}
            source={bgSource}
            resizeMode="cover"
            blurRadius={blur}
          >
            <View
              style={[
                styles.backgroundOverlay,
                {
                  backgroundColor: isUserBackground
                    ? theme['c-content-background']
                    : theme['c-main-background'],
                  opacity: isUserBackground ? picOpacity / 100 : 1,
                },
              ]}
            />
          </ImageBackground>
        ) : null}
        {gradientEnabled && bgSource != null && typeof bgSource === 'object' ? (
          <GradientBackground pic={(bgSource as { uri: string }).uri} blur={blur} />
        ) : null}
        <ScrollView contentContainerStyle={styles.contentContainer}>
          <View onStartShouldSetResponder={() => true}>
            <SettingGroup
              title="播放控制"
              expanded={expandedGroups.playback}
              onToggle={() => toggleGroup('playback')}
            >
              <SettingLyricProgress />
              <SettingPlaybackRate />
            </SettingGroup>
            <SettingGroup
              title="歌词显示"
              expanded={expandedGroups.lyrics}
              onToggle={() => toggleGroup('lyrics')}
            >
              <SettingLrcFontSize direction={direction} />
              <SettingMiniLyricFontSize />
              <SettingLrcAlign />
              <SettingMiniLyricAlign />
              <SettingShowPlayerOnLyric />
            </SettingGroup>
            <SettingGroup
              title="封面显示"
              expanded={expandedGroups.cover}
              onToggle={() => toggleGroup('cover')}
            >
              <SettingCoverSize />
              <SettingCoverRadius />
              <SettingCoverSpin />
            </SettingGroup>
            <SettingGroup
              title="播放信息"
              expanded={expandedGroups.info}
              onToggle={() => toggleGroup('info')}
            >
              <View style={styles.infoRow}>
                <SettingShowSource inline />
                <SettingShowQuality inline />
              </View>
              {/* 「显示专辑」控制的是歌曲信息区里的「歌手 - 专辑」那一段，
                  与上面的平台/音质同属播放信息，但单独占一行，三个挤一行会放不下。
                  这里也走 inline：让复选框左边沿和上排两个并排开关贴齐同一个 groupContent.paddingLeft。 */}
              <SettingShowAlbumName inline />
            </SettingGroup>
            <SettingGroup
              title="背景风格"
              expanded={expandedGroups.background}
              onToggle={() => toggleGroup('background')}
            >
              <SettingBgStyle />
              {/* SettingBgStyle 选「背景图片从哪来」（全局背景图 / 模糊渐变）；
                  下面三项是播放详情页独立的「不透明度 / 模糊度档位」（样式一/二 × 横竖屏 四套独立）。
                  「跟随全局」勾上 → 用主题设置里的全局档位，两个滑块置灰不生效；
                  取消勾选 → 用两个滑块的值。
                  注意：分组里只有一个「跟随全局」，就是下面那个开关（SettingBgStyle 的那项叫「全局背景图」）。
                  背景风格选「模糊渐变」时这三项都不起作用。 */}
              <SettingBgFollowGlobal />
              <SettingBgPicOpacity />
              <SettingBgBlur />
            </SettingGroup>
          </View>
        </ScrollView>
      </View>
    </Popup>
  ) : null
})

const styles = StyleSheet.create({
  group: {
    marginHorizontal: scaleSizeW(12),
    marginBottom: scaleSizeH(12),
  },
  card: {
    borderRadius: scaleSizeH(12),
    overflow: 'hidden',
  },
  groupHeader: {
    minHeight: scaleSizeH(64),
    paddingHorizontal: scaleSizeW(16),
    paddingVertical: scaleSizeH(12),
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerText: {
    flex: 1,
    paddingRight: scaleSizeW(10),
  },
  groupTitle: {
    fontSize: scaleSizeW(15),
    fontWeight: '600',
  },
  groupContent: {
    paddingHorizontal: scaleSizeW(16),
    paddingBottom: scaleSizeH(14),
  },
  // 播放信息组的两个开关并排显示
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  contentContainer: {
    paddingTop: scaleSizeH(8),
    paddingBottom: scaleSizeH(12),
  },
  popupBody: {
    position: 'relative',
    flexShrink: 1,
  },
  background: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    right: 0,
  },
  backgroundOverlay: {
    flex: 1,
  },
})
