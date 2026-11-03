import { Navigation } from 'react-native-navigation'

import {
  HOME_SCREEN,
  PLAY_DETAIL_SCREEN,
  VISUALIZER_SCREEN,
  SONGLIST_DETAIL_SCREEN,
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
import { getStatusBarStyle } from './utils'
import { windowSizeTools } from '@/utils/windowSizeTools'
import { type ListInfoItem } from '@/store/songlist/state'

/**
 * 统一的「从右推入 / 向右退出」动画（与播放详情页保持一致）。
 *
 * ⚠️ 必须写成 `content.enter` / `content.exit`。安卓侧 `ViewAnimationOptions.parse`
 * 只读这两个字段，扁平的 `content: { translationX }` 会被**静默丢掉** ——
 * 表现就是「进入没有动画」。
 *
 * ⚠️ `waitForRender: true`：等目标页画出首帧再起动画，否则推入那 300ms 里
 * 滑的是一张空壳（表现为「先黑屏，然后突然出现界面」）。
 */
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
            duration: 300,
            interpolation: 'decelerate' as const,
          },
        },
        exit: {
          translationX: {
            from: 0,
            to: -parallax,
            duration: 300,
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
  const lockLandscape = settingState.setting['common.lockLandscape']
  if (lockLandscape) {
    const { setScreenOrientation } = require('@/utils/nativeModules/utils')
    setScreenOrientation('landscape')
  }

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
                orientation: lockLandscape ? ['landscape'] : ['portrait', 'landscape'],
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
    void Navigation.popTo(existingPlayDetail.id)
    return
  }
  if (playDetailPushLocked) {
    return
  }

  playDetailPushLocked = true
  if (playDetailPushLockTimer) clearTimeout(playDetailPushLockTimer)
  playDetailPushLockTimer = setTimeout(releasePlayDetailPushLock, PLAY_DETAIL_PUSH_LOCK_TIMEOUT)

  const lockLandscape = settingState.setting['common.lockLandscape']

  const homeComponentId = commonState.componentIds.find((c) => c.name === COMPONENT_IDS.home)?.id
  if (homeComponentId) {
    Navigation.mergeOptions(homeComponentId, {
      layout: {
        orientation: lockLandscape ? ['landscape'] : ['portrait', 'landscape'],
      },
    })
  }

  requestAnimationFrame(() => {
    const theme = themeState.theme
    // 推入动画的位移距离；取不到窗口宽度时兜底 400
    const winWidth = windowSizeTools.getSize().width || 400
    // 底页视差：被覆盖的旧页同步左移这么多（MusicFree 那套系统推入的手感）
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
            orientation: lockLandscape ? ['landscape'] : ['portrait', 'landscape'],
          },
          animations: {
            /*
              进入 / 退出：横向平移 + 底页视差，对齐 MusicFree（`slide_from_right`，约 300ms）。

              ⚠️ 必须写成 `content.enter` / `content.exit` 两段，**不能**用
              `content: { translationX }` 这种扁平写法 —— 安卓侧 `ViewAnimationOptions.parse`
              只读 `enter` / `exit`，扁平字段会被静默丢掉（此前那版就是写平的，
              所以安卓上根本没有动画）。语义：
                push.enter = 新入栈的播放页（右 → 原位）
                push.exit  = 被覆盖的旧页（原位 → 左移 30%，视差）
                pop.enter  = 重新露出的旧页（-30% → 原位）
                pop.exit   = 正在弹出的播放页（原位 → 右侧屏外）

              ⚠️ `waitForRender` 必须开着（2026-11-03 实测）。
              这是 RNN 与 React Navigation 的机制差异：RNN 的 `Navigation.push` 先创建原生
              页面控制器，再等 JS 把内容渲染进去；不等的话，滑进来的就是一个**空壳**
              —— 用户看到 A 对着一块黑屏做位移，滑完 B 才"啪"地盖上（假平移）。
              MusicFree 用的是 React Navigation，页面在 JS 里同步挂载，转场开始时内容已经在树里。

              所以代价逃不掉：动画要等目标页首帧。能优化的只剩"首帧要多久"。
            */
            push: skipAnimation
              ? { waitForRender: true }
              : {
                  waitForRender: true,
                  content: {
                    enter: {
                      translationX: {
                        from: winWidth,
                        to: 0,
                        duration: 300,
                        interpolation: 'decelerate',
                      },
                    },
                    exit: {
                      translationX: {
                        from: 0,
                        to: -parallax,
                        duration: 300,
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
    })
  })
}

export function pushVisualizerScreen(componentId: string) {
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
    })
  })
}

export function pushSonglistDetailScreen(componentId: string, info: ListInfoItem) {
  const theme = themeState.theme

  requestAnimationFrame(() => {
    void Navigation.push(componentId, {
      component: {
        name: SONGLIST_DETAIL_SCREEN,
        passProps: {
          info,
        },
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
              sharedElementTransitions: [
                {
                  fromId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_from_${info.id}`,
                  toId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`,
                  interpolation: { type: 'spring' },
                },
              ],
              elementTransitions: [
                {
                  id: NAV_SHEAR_NATIVE_IDS.songlistDetail_title,
                  alpha: {
                    from: 0, // We don't declare 'to' value as that is the element's current alpha value, here we're essentially animating from 0 to 1
                    duration: 300,
                  },
                  translationX: {
                    from: 16, // Animate translationX from 16dp to 0dp
                    duration: 300,
                  },
                },
              ],
              // content: {
              //   scaleX: {
              //     from: 1.2,
              //     to: 1,
              //     duration: 200,
              //   },
              //   scaleY: {
              //     from: 1.2,
              //     to: 1,
              //     duration: 200,
              //   },
              //   alpha: {
              //     from: 0,
              //     to: 1,
              //     duration: 200,
              //   },
              // },
            },
            pop: {
              sharedElementTransitions: [
                {
                  fromId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_to_${info.id}`,
                  toId: `${NAV_SHEAR_NATIVE_IDS.songlistDetail_pic}_from_${info.id}`,
                  interpolation: { type: 'spring' },
                },
              ],
              elementTransitions: [
                {
                  id: NAV_SHEAR_NATIVE_IDS.songlistDetail_title,
                  alpha: {
                    to: 0, // We don't declare 'to' value as that is the element's current alpha value, here we're essentially animating from 0 to 1
                    duration: 300,
                  },
                  translationX: {
                    to: 16, // Animate translationX from 16dp to 0dp
                    duration: 300,
                  },
                },
              ],
              // content: {
              //   alpha: {
              //     from: 1,
              //     to: 0,
              //     duration: 200,
              //   },
              // },
            },
          },
        },
      },
    })
  })
}
export function pushCommentScreen(componentId: string) {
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
    })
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

export function pushArtistDetailScreen(
  componentId: string,
  artistInfo: { id: string; mid?: string; name: string; picUrl?: string; source?: string }
) {
  const pushKey = `${artistInfo?.source ?? ''}:${artistInfo?.id ?? ''}`
  const now = Date.now()
  if (pushKey === lastArtistPushKey && now - lastArtistPushAt < ARTIST_PUSH_DEDUPE_WINDOW) {
    return Promise.resolve(pushKey)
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: slideFromRight(),
      },
    },
  })
}

export function pushAlbumDetailScreen(componentId: string, albumInfo: any) {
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: slideFromRight(),
      },
    },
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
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
          /*
            ⚠️ 必须是不透明色（`c-page-base`），不能用半透明的 `c-content-background`
            （本主题里它是 #0000001F）。半透明时，push 的那 300ms 里新页面是"透明"的，
            会直接透出下面的旧页面 —— 用户看到的就是"先变透明，然后突然出现界面"。
            `c-page-base` 是主题里压平过的不透明页面底色（theme/themes/index.ts 的 pageBase）。
          */
          componentBackgroundColor: theme['c-page-base'],
          fitSystemWindows: false,
        },
        popGesture: false,
        animations: slideFromRight(),
      },
    },
  })
}
