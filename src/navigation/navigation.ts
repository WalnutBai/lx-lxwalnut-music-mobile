import { Navigation } from 'react-native-navigation'

import {
  HOME_SCREEN,
  PLAY_DETAIL_SCREEN,
  VISUALIZER_SCREEN,
  SONGLIST_DETAIL_SCREEN,
  TOOL_PAGE_SCREEN,
  SIMILAR_SONGS_SCREEN,
  COMMENT_SCREEN,
  ARTIST_DETAIL_SCREEN,
  ALBUM_DETAIL_SCREEN,
  DOWNLOAD_MANAGER_SCREEN,
  THEME_EDITOR_SCREEN,
  PLAY_STATS_SCREEN,
} from './screenNames'

import themeState from '@/store/theme/state'
import playerState from '@/store/player/state'
import settingState from '@/store/setting/state'
import commonState from '@/store/common/state'
import { NAV_SHEAR_NATIVE_IDS, COMPONENT_IDS } from '@/config/constant'
import { getStatusBarStyle, popTo } from './utils'
import { windowSizeTools } from '@/utils/windowSizeTools'
import { shouldForceOrientation, applyLandscapeOrientation } from '@/utils/landscape'
import { type ListInfoItem } from '@/store/songlist/state'

const PUSH_SLOT_TIMEOUT = 1200
const inFlightPushes = new Set<string>()

const handlePushError = (err: unknown) => {
  if (__DEV__) console.warn('[Navigation] push failed:', err instanceof Error ? err.message : err)
}

const releasePushSlot = (screen: string) => {
  inFlightPushes.delete(screen)
}

const handleGuardedPushError = (screen: COMPONENT_IDS) => (err: unknown) => {
  releasePushSlot(screen)
  handlePushError(err)
}

const acquirePushSlot = (screen: COMPONENT_IDS) => {
  if (inFlightPushes.has(screen)) {
    if (__DEV__) console.warn('[Navigation] push ignored, slot in flight:', screen)
    return false
  }
  inFlightPushes.add(screen)
  const knownIds = new Set(commonState.componentIds.map((component) => component.id))
  let timer: ReturnType<typeof setTimeout> | null = null
  const stopWatching = () => {
    if (timer) clearTimeout(timer)
    timer = null
    global.state_event.off('componentIdsUpdated', handleIds)
  }
  const handleIds = (ids: Array<{ name: COMPONENT_IDS; id: string }>) => {
    if (!ids.some((component) => component.name === screen && !knownIds.has(component.id))) return
    stopWatching()
    releasePushSlot(screen)
  }
  timer = setTimeout(() => {
    stopWatching()
    releasePushSlot(screen)
  }, PUSH_SLOT_TIMEOUT)
  global.state_event.on('componentIdsUpdated', handleIds)
  return true
}

function slideFromRight() {
  const width = windowSizeTools.getSize().width || 400
  const parallax = Math.round(width * 0.3)
  return {
    push: {
      waitForRender: true,
      content: {
        enter: {
          translationX: {
            from: width,
            to: 0,
            duration: 340,
            interpolation: 'decelerate' as const,
          },
        },
        exit: {
          translationX: {
            from: 0,
            to: -parallax,
            duration: 340,
            interpolation: 'decelerate' as const,
          },
        },
      },
    },
    pop: {
      content: {
        enter: {
          translationX: {
            from: -parallax,
            to: 0,
            duration: 280,
            interpolation: 'decelerate' as const,
          },
        },
        exit: {
          translationX: {
            from: 0,
            to: width,
            duration: 280,
            interpolation: 'decelerate' as const,
          },
        },
      },
    },
  }
}

export async function pushHomeScreen() {
  /*
    Navigation.setDefaultOptions({
      topBar: {
        background: {
          color: '#039893',
        },
        title: {
          color: 'white',
        },
        backButton: {
          title: '', // Remove previous screen name from back button
          color: 'white',
        },
        buttonColor: 'white',
      },
      statusBar: {
        style: 'light',
      },
      layout: {
        orientation: ['portrait'],
      },
      bottomTabs: {
        titleDisplayMode: 'alwaysShow',
      },
      bottomTab: {
        textColor: 'gray',
        selectedTextColor: 'black',
        iconColor: 'gray',
        selectedIconColor: 'black',
      },
    })
  */

  const theme = themeState.theme
  // 统一方向决策：车机/投屏自动锁横屏；非车机环境不干预（对齐 26.09.20）。
  const lockLandscape = applyLandscapeOrientation()

  return Navigation.setRoot({
    root: {
      stack: {
        children: [
          {
            component: {
              name: HOME_SCREEN,
              options: {
                topBar: {
                  visible: false,
                  height: 0,
                  drawBehind: false,
                },
                statusBar: {
                  drawBehind: true,
                  visible: !settingState.setting['common.hideStatusBar'],
                  style: getStatusBarStyle(theme.isDark),
                  backgroundColor: 'transparent',
                },
                navigationBar: {
                  visible: !settingState.setting['common.hideNavigationBar'],
                  backgroundColor: 'transparent',
                },
                orientation: lockLandscape ? ['landscape'] : [],
                layout: {
                  componentBackgroundColor: theme['c-root-background'],
                  fitSystemWindows: false,
                },
                gestureEnabled: false,
              },
            },
          },
        ],
      },
    },
  })
}
const PLAY_DETAIL_PUSH_LOCK_TIMEOUT = 2000
let playDetailPushLocked = false
let playDetailPushLockTimer: ReturnType<typeof setTimeout> | null = null
let playDetailPushSeen = false

const releasePlayDetailPushLock = () => {
  playDetailPushLocked = false
  if (playDetailPushLockTimer) {
    clearTimeout(playDetailPushLockTimer)
    playDetailPushLockTimer = null
  }
}

let playDetailPushLockWatched = false
const watchPlayDetailPushLock = () => {
  if (playDetailPushLockWatched) return
  if (!global.state_event) return
  playDetailPushLockWatched = true
  global.state_event.on('componentIdsUpdated', (ids) => {
    const hasPlayDetail = ids.some((c) => c.name === COMPONENT_IDS.playDetail)
    if (hasPlayDetail) {
      playDetailPushSeen = true
      releasePlayDetailPushLock()
    } else if (playDetailPushSeen) {
      playDetailPushSeen = false
      releasePlayDetailPushLock()
    }
  })
}

export function pushPlayDetailScreen(componentId: string, skipAnimation = false) {
  watchPlayDetailPushLock()
  const existingPlayDetail = commonState.componentIds.find(
    (c) => c.name === COMPONENT_IDS.playDetail
  )
  if (existingPlayDetail) {
    const topId = commonState.componentIds[commonState.componentIds.length - 1]?.id
    if (topId === existingPlayDetail.id) return
    void popTo(existingPlayDetail.id)
    return
  }
  if (playDetailPushLocked) {
    return
  }

  playDetailPushLocked = true
  if (playDetailPushLockTimer) clearTimeout(playDetailPushLockTimer)
  playDetailPushLockTimer = setTimeout(releasePlayDetailPushLock, PLAY_DETAIL_PUSH_LOCK_TIMEOUT)

  const lockLandscape = shouldForceOrientation()

  const homeComponentId = commonState.componentIds.find((c) => c.name === COMPONENT_IDS.home)?.id
  if (homeComponentId) {
    Navigation.mergeOptions(homeComponentId, {
      layout: {
        orientation: lockLandscape ? ['landscape'] : [],
      },
    })
  }

  requestAnimationFrame(() => {
    const theme = themeState.theme

    const winWidth = windowSizeTools.getSize().width || 400

    const parallax = Math.round(winWidth * 0.3)

    void Navigation.push(componentId, {
      component: {
        name: PLAY_DETAIL_SCREEN,
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: !settingState.setting['common.hideStatusBar'],
            style: getStatusBarStyle(theme.isDark),
            backgroundColor: 'transparent',
          },
          navigationBar: {
            visible: !settingState.setting['common.hideNavigationBar'],
            backgroundColor: 'transparent',
          },
          layout: {
            componentBackgroundColor: theme['c-content-background'],
            fitSystemWindows: false,
            orientation: lockLandscape ? ['landscape'] : [],
          },
          animations: {
            push: skipAnimation
              ? { waitForRender: true }
              : {
                  waitForRender: true,
                  content: {
                    enter: {
                      translationX: {
                        from: winWidth,
                        to: 0,
                        duration: 340,
                        interpolation: 'decelerate',
                      },
                    },
                    exit: {
                      translationX: {
                        from: 0,
                        to: -parallax,
                        duration: 340,
                        interpolation: 'decelerate',
                      },
                    },
                  },
                },
            pop: {
              content: {
                enter: {
                  translationX: {
                    from: -parallax,
                    to: 0,
                    duration: 300,
                    interpolation: 'decelerate',
                  },
                },
                exit: {
                  translationX: {
                    from: 0,
                    to: winWidth,
                    duration: 300,
                    interpolation: 'decelerate',
                  },
                },
              },
            },
          },
        },
      },
    }).catch(handlePushError)
  })
}

export function pushVisualizerScreen(componentId: string) {
  if (!acquirePushSlot(COMPONENT_IDS.visualizer)) return
  requestAnimationFrame(() => {
    void Navigation.push(componentId, {
      component: {
        name: VISUALIZER_SCREEN,
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: false,
            style: 'light',
            backgroundColor: 'transparent',
          },
          navigationBar: {
            visible: false,
            backgroundColor: '#000',
          },
          layout: {
            componentBackgroundColor: '#000',
            orientation: ['landscape'],
          },
        },
      },
    }).catch(handleGuardedPushError(COMPONENT_IDS.visualizer))
  })
}

export function pushToolPageScreen(componentId: string, page: 'plugin' | 'theme' | 'download') {
  const theme = themeState.theme
  void Navigation.push(componentId, {
    component: {
      name: TOOL_PAGE_SCREEN,
      passProps: { page },
      options: {
        topBar: { visible: false, height: 0, drawBehind: false },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          visible: !settingState.setting['common.hideNavigationBar'],
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
      },
    },
  }).catch(handlePushError)
}

export function pushCommentScreen(componentId: string) {
  if (!acquirePushSlot(COMPONENT_IDS.comment)) return
  /*
    Navigation.setDefaultOptions({
      topBar: {
        background: {
          color: '#039893',
        },
        title: {
          color: 'white',
        },
        backButton: {
          title: '', // Remove previous screen name from back button
          color: 'white',
        },
        buttonColor: 'white',
      },
      statusBar: {
        style: 'light',
      },
      layout: {
        orientation: ['portrait'],
      },
      bottomTabs: {
        titleDisplayMode: 'alwaysShow',
      },
      bottomTab: {
        textColor: 'gray',
        selectedTextColor: 'black',
        iconColor: 'gray',
        selectedIconColor: 'black',
      },
    })
  */
  requestAnimationFrame(() => {
    const theme = themeState.theme

    void Navigation.push(componentId, {
      component: {
        name: COMMENT_SCREEN,
        options: {
          topBar: {
            visible: false,
            height: 0,
            drawBehind: false,
          },
          statusBar: {
            drawBehind: true,
            visible: !settingState.setting['common.hideStatusBar'],
            style: getStatusBarStyle(theme.isDark),
            backgroundColor: 'transparent',
          },
          navigationBar: {
            visible: !settingState.setting['common.hideNavigationBar'],
            backgroundColor: 'transparent',
          },
          layout: {
            componentBackgroundColor: theme['c-content-background'],
            fitSystemWindows: false,
          },
          animations: {
            push: {
              content: {
                translationX: {
                  from: windowSizeTools.getSize().width,
                  to: 0,
                  duration: 300,
                },
              },
            },
            pop: {
              content: {
                translationX: {
                  from: 0,
                  to: windowSizeTools.getSize().width,
                  duration: 300,
                },
              },
            },
          },
        },
      },
    }).catch(handleGuardedPushError(COMPONENT_IDS.comment))
  })
}

//   /*
//           color: '#039893',
//         },
//         title: {
//           color: 'white',
//         },
//         backButton: {
//           title: '', // Remove previous screen name from back button
//           color: 'white',
//         },
//         buttonColor: 'white',
//       },
//       statusBar: {
//         style: 'light',
//       },
//       layout: {
//         orientation: ['portrait'],
//       },
//       bottomTabs: {
//         titleDisplayMode: 'alwaysShow',
//       },
//       bottomTab: {
//         textColor: 'gray',
//         selectedTextColor: 'black',
//         iconColor: 'gray',
//         selectedIconColor: 'black',
//       },
//     })
//   */

//     void Navigation.push(componentId, {
//       component: {
//         name: SETTING_SCREEN,
//         options: {
//           topBar: {
//             visible: false,
//             height: 0,
//             drawBehind: false,
//           },
//           statusBar: {
//             drawBehind: true,
//             visible: true,
//             style: getStatusBarStyle(theme.isDark),
//             backgroundColor: 'transparent',
//           },
//           navigationBar: {
//             // visible: false,
//             backgroundColor: theme['c-content-background'],
//           },
//           layout: {
//             componentBackgroundColor: theme['c-content-background'],
//             fitSystemWindows: false,
//           },
//           animations: {
//             push: {
//               content: {
//                 translationX: {
//                   from: windowSizeTools.getSize().width,
//                   to: 0,
//                   duration: 300,
//                 },
//               },
//             },
//             pop: {
//               content: {
//                 translationX: {
//                   from: 0,
//                   to: windowSizeTools.getSize().width,
//                   duration: 300,
//                 },
//               },
//             },
//           },
//         },
//       },
//   })
// }

/*
export function pushSingleScreenApp() {
  Navigation.setRoot({
    root: {
      stack: {
        children: [{
          component: {
            name: SINGLE_APP_SCREEN,
            options: {
              topBar: {
                title: {
                  text: 'SINGLE SCREEN APP',
                },
                leftButtons: [
                  {
                    id: 'nav_user_btn',
                    icon: require('assets/icons/ic_nav_user.png'),
                    color: 'white',
                  },
                ],
                rightButtons: [
                  {
                    id: 'nav_logout_btn',
                    icon: require('assets/icons/ic_nav_logout.png'),
                    color: 'white',
                  },
                ],
              },
            },
          },
        }],
      },
    },
  })
}

export function pushTabBasedApp() {
  Navigation.setRoot({
    root: {
      bottomTabs: {
        children: [{
          stack: {
            children: [{
              component: {
                name: TAB1_SCREEN,
                options: {
                  topBar: {
                    title: {
                      text: 'TAB 1',
                    },
                    leftButtons: [
                      {
                        id: 'nav_user_btn',
                        icon: require('assets/icons/ic_nav_user.png'),
                        color: 'white',
                      },
                    ],
                    rightButtons: [
                      {
                        id: 'nav_logout_btn',
                        icon: require('assets/icons/ic_nav_logout.png'),
                        color: 'white',
                      },
                    ],
                  },
                },
              },
            }],
            options: {
              bottomTab: {
                icon: require('assets/icons/ic_tab_home.png'),
                testID: 'FIRST_TAB_BAR_BUTTON',
                text: 'Tab1',
              },
            },
          },
        },
        {
          stack: {
            children: [{
              component: {
                name: TAB2_SCREEN,
                options: {
                  topBar: {
                    title: {
                      text: 'TAB 2',
                    },
                    leftButtons: [
                      {
                        id: 'nav_user_btn',
                        icon: require('assets/icons/ic_nav_user.png'),
                        color: 'white',
                      },
                    ],
                    rightButtons: [
                      {
                        id: 'nav_logout_btn',
                        icon: require('assets/icons/ic_nav_logout.png'),
                        color: 'white',
                      },
                    ],
                  },
                },
              },
            }],
            options: {
              bottomTab: {
                icon: require('assets/icons/ic_tab_menu.png'),
                testID: 'SECOND_TAB_BAR_BUTTON',
                text: 'Tab2',
              },
            },
          },
        }],
      },
    },
  })
}
 */
const ARTIST_PUSH_DEDUPE_WINDOW = 600
let lastArtistPushKey = ''
let lastArtistPushAt = 0
let lastArtistPushComponentId = ''

const findTopArtistComponentId = () => {
  for (let i = commonState.componentIds.length - 1; i >= 0; i--) {
    const component = commonState.componentIds[i]
    if (component.name === COMPONENT_IDS.ARTIST_DETAIL) return component.id
  }
  return ''
}

export function pushArtistDetailScreen(
  componentId: string,
  artistInfo: { id: string; mid?: string; name: string; picUrl?: string; source?: string }
) {
  const pushKey = `${artistInfo?.source ?? ''}:${artistInfo?.id ?? ''}`
  const now = Date.now()
  if (pushKey === lastArtistPushKey && now - lastArtistPushAt < ARTIST_PUSH_DEDUPE_WINDOW) {
    return Promise.resolve(findTopArtistComponentId() || lastArtistPushComponentId)
  }
  lastArtistPushKey = pushKey
  lastArtistPushAt = now

  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: ARTIST_DETAIL_SCREEN,
      passProps: {
        artistInfo,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: slideFromRight(),
      },
    },
  }).then(
    (id) => {
      lastArtistPushComponentId = id
      return id
    },
    (err) => {
      handlePushError(err)
      return ''
    }
  )
}

export function pushAlbumDetailScreen(componentId: string, albumInfo: any) {
  if (!acquirePushSlot(COMPONENT_IDS.ALBUM_DETAIL_SCREEN)) return Promise.resolve('')
  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: ALBUM_DETAIL_SCREEN,
      passProps: {
        albumInfo,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: slideFromRight(),
      },
    },
  }).catch((err) => {
    handleGuardedPushError(COMPONENT_IDS.ALBUM_DETAIL_SCREEN)(err)
    return ''
  })
}

export function pushDownloadManagerScreen(componentId: string) {
  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: DOWNLOAD_MANAGER_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        animations: slideFromRight(),
      },
    },
  })
}

export function pushPlayStatsScreen(componentId: string) {
  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: PLAY_STATS_SCREEN,
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        animations: slideFromRight(),
      },
    },
  })
}

export function pushSimilarSongsScreen(
  componentId: string,
  similarSongs: LX.Music.MusicInfoOnline[]
) {
  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: SIMILAR_SONGS_SCREEN,
      passProps: {
        similarSongs,
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        animations: slideFromRight(),
      },
    },
  })
}

export function pushThemeEditorScreen(componentId: string, themeId?: string) {
  const theme = themeState.theme
  return Navigation.push(componentId, {
    component: {
      name: THEME_EDITOR_SCREEN,
      passProps: {
        themeId: themeId || '',
      },
      options: {
        topBar: {
          visible: false,
          height: 0,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        layout: {
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: false,
        animations: slideFromRight(),
      },
    },
  })
}
