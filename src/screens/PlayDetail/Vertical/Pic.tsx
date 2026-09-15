import { memo, useEffect, useMemo, useRef, useCallback, useState } from 'react'
import { View, Animated, Easing, TouchableWithoutFeedback, Platform } from 'react-native'
import { useIsPlay, usePlayMusicInfo, usePlayerMusicInfo } from '@/store/player/hook'
import { useWindowSize } from '@/utils/hooks'
import { NAV_SHEAR_NATIVE_IDS } from '@/config/constant'
import { HEADER_HEIGHT } from './components/Header'
import Image from '@/components/common/Image'
import { useStatusbarHeight } from '@/store/common/hook'
import { useSettingValue } from '@/store/setting/hook'
import { createStyle, toast, requestStoragePermission } from '@/utils/tools'
import Menu, { type MenuType, type Menus } from '@/components/common/Menu'
import { addTask } from '@/core/download'
import RNFetchBlob from 'rn-fetch-blob'
import { getPicUrl } from '@/core/music/online'
import { getFileExtensionFromUrl } from '@/screens/Home/Views/Mylist/MusicList/download/utils'
import settingState from '@/store/setting/state'
import { getPreferredQuality } from '@/core/music/utils'

export default memo(
  ({ componentId, maxCoverHeight }: { componentId: string; maxCoverHeight?: number }) => {
    const musicInfo = usePlayMusicInfo()
    // 封面与底部播放器同数据源：state.musicInfo.pic 由 getPicPath 实时提取（本地歌曲走 readPic(filePath)），
    // 对本地歌曲有效且无需依赖扫描时存的死 picUrl。注意 usePlayMusicInfo 返回的是 playMusicInfo，
    // 本身没有 pic 字段，必须用 usePlayerMusicInfo（state.musicInfo）拿实时封面。
    const playerMusicInfo = usePlayerMusicInfo()
    const { width: winWidth, height: winHeight } = useWindowSize()
    const statusBarHeight = useStatusbarHeight()
    const isPlay = useIsPlay()
    const isCoverSpin = useSettingValue('playDetail.isCoverSpin')
    const coverSizeRaw = useSettingValue('playDetail.style.coverSize')
    const coverSize = typeof coverSizeRaw === 'number' && !isNaN(coverSizeRaw) ? coverSizeRaw : 100
    const coverRadius = useSettingValue('playDetail.style.coverRadius')
    const style = useSettingValue('playDetail.style.newUI')
    const isNewUI = style !== 'v1' && style !== false
    const spinValue = useRef(new Animated.Value(0)).current
    const animationRef = useRef<Animated.CompositeAnimation | null>(null)
    const isAnimating = useRef(false)
    // 原生驱动下 spinValue.stopAnimation(cb) 的回调是异步的（走 NativeAnimatedAPI.getValue），
    // 可能在 stopAnimation() 之后才回来。每次启停都递增该令牌，作废尚未触发的旧回调。
    const animTokenRef = useRef(0)
    const menuRef = useRef<MenuType>(null)
    const coverRef = useRef<View>(null)
    const [menuVisible, setMenuVisible] = useState(false)
    const shouldForceLayerComposition =
      Platform.OS === 'android' && global.lx.isCarMode && isCoverSpin
    const isUnmounted = useRef(false)

    const createAnimation = useCallback(
      (value: number) => {
        return Animated.timing(spinValue, {
          toValue: 1,
          duration: 25000 * (1 - value),
          easing: Easing.linear,
          useNativeDriver: true,
        })
      },
      [spinValue]
    )

    const startAnimation = useCallback(() => {
      if (isAnimating.current || !isCoverSpin || isUnmounted.current) return
      isAnimating.current = true
      const token = ++animTokenRef.current
      spinValue.stopAnimation((value) => {
        // 回调是异步的，可能在 stopAnimation() 之后才触发；此时必须丢弃，
        // 否则会把已停止的旋转重新启动（横屏切回竖屏后矩形封面持续自转）。
        if (isUnmounted.current || token !== animTokenRef.current || !isAnimating.current) return
        animationRef.current = createAnimation(value)
        animationRef.current.start(({ finished }) => {
          if (finished && isAnimating.current && !isUnmounted.current) {
            spinValue.setValue(0)
            isAnimating.current = false
            startAnimation()
          }
        })
      })
    }, [spinValue, createAnimation, isCoverSpin])

    const stopAnimation = useCallback(() => {
      // 先作废挂起中的启动回调，再处理停止
      animTokenRef.current++
      if (!isAnimating.current) return
      isAnimating.current = false
      animationRef.current?.stop()
      animationRef.current = null
      spinValue.stopAnimation()
    }, [spinValue])

    useEffect(() => {
      if (isPlay && isCoverSpin) {
        startAnimation()
      } else {
        stopAnimation()
        if (!isCoverSpin) {
          spinValue.setValue(0)
        }
      }
    }, [isPlay, isCoverSpin, startAnimation, stopAnimation, spinValue])

    useEffect(() => {
      stopAnimation()
      spinValue.setValue(0)
      if (isPlay && isCoverSpin) {
        startAnimation()
      }
    }, [musicInfo.musicInfo?.id, isCoverSpin, startAnimation, stopAnimation, spinValue])

    useEffect(() => {
      return () => {
        isUnmounted.current = true
        stopAnimation()
      }
    }, [stopAnimation])

    const spin = spinValue.interpolate({
      inputRange: [0, 1],
      outputRange: ['0deg', '360deg'],
    })

    const imageContainerStyle = useMemo(() => {
      const isSmallWindow = winHeight < 700
      const availableHeight = winHeight - statusBarHeight - HEADER_HEIGHT
      let heightLimit: number
      if (maxCoverHeight != null) {
        heightLimit = maxCoverHeight
      } else if (isNewUI) {
        heightLimit = availableHeight * (isSmallWindow ? 0.3 : 0.45)
      } else {
        heightLimit = availableHeight * 0.5
      }
      const widthLimit = isNewUI ? winWidth * (isSmallWindow ? 0.55 : 0.65) : winWidth * 0.85
      const baseWidth = Math.min(widthLimit, heightLimit)
      const imgWidth = baseWidth * (coverSize / 100)
      const radius = isCoverSpin ? imgWidth / 2 : coverRadius
      return {
        width: imgWidth,
        height: imgWidth,
        borderRadius: radius,
        elevation: 3,
        opacity: 1,
        backgroundColor: 'transparent',
        overflow: 'hidden',
      }
    }, [
      statusBarHeight,
      winHeight,
      winWidth,
      isCoverSpin,
      coverSize,
      coverRadius,
      isNewUI,
      maxCoverHeight,
    ])

    const imageStyle = useMemo(
      () =>
        ({
          width: '100%',
          height: '100%',
          borderRadius: imageContainerStyle.borderRadius,
        }) as any,
      [imageContainerStyle.borderRadius]
    )

    const animatedCoverStyle = useMemo(
      () =>
        ({
          position: 'absolute' as const,
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backfaceVisibility: 'hidden' as const,
          transform: [{ rotate: spin }],
          borderRadius: imageContainerStyle.borderRadius,
        }) as any,
      [spin, imageContainerStyle.borderRadius]
    )

    const menus = useMemo(
      (): Menus => [
        { action: 'download_song', label: '下载歌曲' },
        { action: 'download_pic', label: '下载封面' },
      ],
      []
    )

    const handleLongPress = () => {
      if (!coverRef.current) return
      coverRef.current.measure((x, y, w, h, px, py) => {
        setMenuVisible(true)
        requestAnimationFrame(() => {
          menuRef.current?.show({ x: px, y: py, w, h })
        })
      })
    }

    const handleMenuPress = ({ action }: (typeof menus)[number]) => {
      switch (action) {
        case 'download_song':
          if (musicInfo.musicInfo) {
            const quality = getPreferredQuality(musicInfo.musicInfo.source, 'download')
            addTask(musicInfo.musicInfo as LX.Music.MusicInfo, quality)
          }
          break
        case 'download_pic':
          if (musicInfo.musicInfo) {
            void (async () => {
              try {
                const isGranted = await requestStoragePermission()
                if (isGranted === false) {
                  toast('没有存储权限，无法下载', 'short')
                  return
                }

                toast('正在下载封面...', 'short')
                const picUrl = await getPicUrl({
                  musicInfo: musicInfo.musicInfo as LX.Music.MusicInfoOnline,
                  isRefresh: true,
                })
                const extension = getFileExtensionFromUrl(picUrl)
                const picBaseDir = RNFetchBlob.fs.dirs.PictureDir || RNFetchBlob.fs.dirs.DownloadDir
                const downloadDir = `${picBaseDir}/LX-N-Music`
                const mInfo = musicInfo.musicInfo as LX.Music.MusicInfo
                const fileName = `${mInfo.name}_${mInfo.singer}.${extension}`.replace(
                  /[\\/:*?"<>|]/g,
                  '_'
                )
                const filePath = `${downloadDir}/${fileName}`

                const exists = await RNFetchBlob.fs.exists(downloadDir)
                if (!exists) {
                  try {
                    await RNFetchBlob.fs.mkdir(downloadDir)
                  } catch (e) {
                    console.warn('mkdir failed')
                  }
                }

                const targetPath = (await RNFetchBlob.fs.exists(downloadDir))
                  ? filePath
                  : `${picBaseDir}/${fileName}`

                await RNFetchBlob.config({ path: targetPath }).fetch('GET', picUrl)
                await RNFetchBlob.fs.scanFile([{ path: targetPath }])
                toast(`封面已保存到: ${targetPath}`, 'long')
              } catch (err: any) {
                toast(`下载封面失败: ${err.message}`, 'long')
              }
            })()
          }
          break
      }
    }

    const containerStyle = useMemo(() => {
      const baseStyle = isNewUI ? styles.containerNew : styles.container
      if (maxCoverHeight != null) {
        return { ...baseStyle, maxHeight: maxCoverHeight }
      }
      return baseStyle
    }, [isNewUI, maxCoverHeight])

    const clampedImageStyle = useMemo(() => {
      if (maxCoverHeight != null) {
        return {
          ...imageContainerStyle,
          maxWidth: maxCoverHeight,
          maxHeight: maxCoverHeight,
        }
      }
      return imageContainerStyle
    }, [imageContainerStyle, maxCoverHeight])

    return (
      <View style={containerStyle}>
        <TouchableWithoutFeedback onLongPress={handleLongPress}>
          <View
            ref={coverRef}
            collapsable={false}
            style={[styles.content, clampedImageStyle, { overflow: 'hidden' }]}
            renderToHardwareTextureAndroid={shouldForceLayerComposition}
            needsOffscreenAlphaCompositing={shouldForceLayerComposition}
          >
            <Animated.View
              style={animatedCoverStyle}
              renderToHardwareTextureAndroid={shouldForceLayerComposition}
              needsOffscreenAlphaCompositing={shouldForceLayerComposition}
            >
              <Image
                // 与底部播放器同数据源：state.musicInfo.pic 由 getPicPath 实时提取（本地歌曲走 readPic(filePath)），
                // 不用扫描时存的 meta.picUrl（可能为空或指向已失效的 local-media-covers 缓存）
                url={playerMusicInfo.pic}
                nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_pic}
                style={imageStyle}
              />
            </Animated.View>
          </View>
        </TouchableWithoutFeedback>
        {menuVisible ? (
          <Menu
            ref={menuRef}
            menus={menus}
            onPress={handleMenuPress}
            onHide={() => setMenuVisible(false)}
            presentation="sheet"
            musicInfo={musicInfo.musicInfo}
          />
        ) : null}
      </View>
    )
  }
)

const styles = createStyle({
  container: {
    flexGrow: 1,
    flexShrink: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: '3%',
  },
  containerNew: {
    flexGrow: 0,
    flexShrink: 0,
    marginTop: 30,
    paddingBottom: 5,
  },
  content: {
    backgroundColor: 'rgba(0,0,0,0)',
  },
})
