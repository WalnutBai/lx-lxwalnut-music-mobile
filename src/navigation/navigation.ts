import { Navigation } from 'react-native-navigation'
// import { InteractionManager } from 'react-native'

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
import { diagLog } from '@/utils/jankMonitor'

// const store = getStore()
// const getTheme = () => getter('common', 'theme')(store.getState())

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
                  componentBackgroundColor: theme['c-content-background'],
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
/*
  播放详情页 push 去重锁。

  进播放详情页要先建原生页面再渲染，这段「点了没反应」的窗口里用户会反复点，
  而 Navigation.push 本身不去重 —— 点三下就压进三个播放详情页，返回要退三次，
  多份实例还会叠加（更多菜单、播放/歌词状态都被复制一份）。
  这里在唯一的 push 出口加锁：锁住期间丢弃重复请求，等播放详情页真正挂载
  （componentIds 里出现 playDetail）或它被 pop 掉（说明是下一次打开）时解锁，
  另有超时兜底。锁只拦「同一次打开的并发点击」，不拦用户正常的下一次打开。
*/
const PLAY_DETAIL_PUSH_LOCK_TIMEOUT = 2000
let playDetailPushLocked = false
let playDetailPushLockTimer: ReturnType<typeof setTimeout> | null = null
// 本次打开是否已经看到播放详情页进入导航栈，用于区分「还没打开」与「打开后又被关掉」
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
      // 播放详情页已挂载，这次打开完成
      playDetailPushSeen = true
      releasePlayDetailPushLock()
    } else if (playDetailPushSeen) {
      // 播放详情页已被 pop 掉，放开锁以便下次打开
      playDetailPushSeen = false
      releasePlayDetailPushLock()
    }
  })
}

export function pushPlayDetailScreen(componentId: string, skipAnimation = false) {
  watchPlayDetailPushLock()
  // 栈里已经有播放详情页：无论是连点还是从播放详情页内再次触发，都不再压新页
  if (commonState.componentIds.some((c) => c.name === COMPONENT_IDS.playDetail)) {
    diagLog('DETAIL_NAV', 'push blocked', 'reason=play-detail-already-open')
    return
  }
  // 上一次打开还在路上（原生页面尚未挂载），丢弃这次重复点击
  if (playDetailPushLocked) {
    diagLog('DETAIL_NAV', 'push blocked', 'reason=push-lock-pending')
    return
  }

  playDetailPushLocked = true
  if (playDetailPushLockTimer) clearTimeout(playDetailPushLockTimer)
  playDetailPushLockTimer = setTimeout(releasePlayDetailPushLock, PLAY_DETAIL_PUSH_LOCK_TIMEOUT)

  const lockLandscape = settingState.setting['common.lockLandscape']

  // 进入播放器前，先把首页方向同步为当前策略：
  // 这样从播放器 pop 回首页时，首页本身已是正确的方向，不会出现「先竖屏闪一下再被拉横屏」。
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
    const hasPic = !!playerState.musicInfo.pic
    diagLog('DETAIL_NAV', 'push dispatched', `hasPic=${hasPic}`, `skipAnimation=${skipAnimation}`)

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
              waitForRender：等新页面首帧真正渲染完成后再入栈/开始转场。
              启动自动打开播放详情页时，新页面的 JS root 渲染排在启动初始化任务之后；
              不等首帧的话，原生会先把页面底色亮出来（用户看到一段白屏），
              JS 渲染出来后白屏才结束。等待期间保持上一个页面可见。
            */
            push: skipAnimation
              ? { waitForRender: true }
              : hasPic
                ? {
                    waitForRender: true,
                    sharedElementTransitions: [
                      {
                        fromId: NAV_SHEAR_NATIVE_IDS.playDetail_pic,
                        toId: NAV_SHEAR_NATIVE_IDS.playDetail_pic,
                        interpolation: { type: 'spring' },
                      },
                    ],
                    elementTransitions: [
                      {
                        id: NAV_SHEAR_NATIVE_IDS.playDetail_header,
                        alpha: {
                          from: 0,
                          duration: 300,
                        },
                        translationY: {
                          from: -32,
                          duration: 300,
                        },
                      },
                      {
                        id: NAV_SHEAR_NATIVE_IDS.playDetail_player,
                        alpha: {
                          from: 0,
                          duration: 300,
                        },
                        translationY: {
                          from: 32,
                          duration: 300,
                        },
                      },
                    ],
                  }
                : {
                    waitForRender: true,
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
    }).then(() => {
      diagLog('DETAIL_NAV', 'push resolved', 'play detail screen mounted')
    })
  })
}

export function pushVisualizerScreen(componentId: string) {
  const theme = themeState.theme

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
            // 可视化（Web 播放）始终强制横屏，不随「强制横屏」开关与设备当前方向变化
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

// export function pushSettingScreen(componentId: string) {
//   /*
//     Navigation.setDefaultOptions({
//       topBar: {
//         background: {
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
//     const theme = themeState.theme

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
/*
  同一歌手详情页的防重复时间窗（ms）。
  Navigation.push 本身不去重，用户快速连点两下时两次调用都会落到原生导航，
  同一个歌手就被压进两个详情页（返回要退两次）。这里在唯一的 push 出口记录
  最近一次的目标与时刻，窗口内命中同一目标直接忽略。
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        popGesture: true,
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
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
          componentBackgroundColor: theme['c-content-background'],
          fitSystemWindows: false,
        },
        animations: {
          push: {
            content: {
              translationX: {
                from: windowSizeTools.getSize().width,
                to: 0,
                duration: 200,
              },
            },
          },
          pop: {
            content: {
              translationX: {
                from: 0,
                to: windowSizeTools.getSize().width,
                duration: 200,
              },
            },
          },
        },
      },
    },
  })
}
