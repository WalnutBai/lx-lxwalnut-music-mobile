import { Navigation } from 'react-native-navigation'
import {
  VERSION_MODAL,
  PACT_MODAL,
  SYNC_MODE_MODAL,
  ANNOUNCEMENT_MODAL,
  XIAOAI_HELP_MODAL,
  XIAOAI_DEVICE_MODAL,
  ANDROID_VERSION_WARNING_MODAL,
  COLOR_PICKER_MODAL,
  ARTIST_SELECTOR_MODAL,
} from './screenNames'
import themeState from '@/store/theme/state'
import settingState from '@/store/setting/state'

export const getStatusBarStyle = (isDark: boolean) => (isDark ? 'light' : 'dark')

export const dismissOverlay = async (compId: string) => Navigation.dismissOverlay(compId)

export const pop = async (compId: string) => {
  try {
    await Navigation.pop(compId)
  } catch {}
}
const popToRoot = async (compId: string) => {
  try {
    await Navigation.popToRoot(compId)
  } catch {}
}
export const popTo = async (compId: string) => {
  try {
    await Navigation.popTo(compId)
  } catch {}
}

export const showPactModal = () => {
  const theme = themeState.theme

  void Navigation.showOverlay({
    component: {
      name: PACT_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          // visible: false,
          backgroundColor: 'transparent',
        },
        // animations: {

        //   showModal: {
        //     enter: {
        //       enabled: true,
        //       alpha: {
        //         from: 0,
        //         to: 1,
        //         duration: 300,
        //       },
        //     },
        //     exit: {
        //       enabled: true,
        //       alpha: {
        //         from: 1,
        //         to: 0,
        //         duration: 300,
        //       },
        //     },
        //   },
        // },
      },
    },
  })
}

export const showVersionModal = (): Promise<boolean> => {
  const theme = themeState.theme

  return Navigation.showOverlay({
    component: {
      name: VERSION_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  })
    .then(() => true)
    .catch((err) => {
      console.error('[Version] Failed to show overlay:', err instanceof Error ? err.message : err)
      return false
    })
}

export const showSyncModeModal = () => {
  const theme = themeState.theme

  void Navigation.showOverlay({
    component: {
      name: SYNC_MODE_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          // visible: false,
          backgroundColor: 'transparent',
        },
        // animations: {

        //   showModal: {
        //     enter: {
        //       enabled: true,
        //       alpha: {
        //         from: 0,
        //         to: 1,
        //         duration: 300,
        //       },
        //     },
        //     exit: {
        //       enabled: true,
        //       alpha: {
        //         from: 1,
        //         to: 0,
        //         duration: 300,
        //       },
        //     },
        //   },
        // },
      },
    },
  })
}

// export const showToast = (text) => {
//   Navigation.showOverlay({
//     component: {
//       name: TOAST_SCREEN,
//     },
//   })
// }

export const showAnnouncementModal = (): Promise<boolean> => {
  const theme = themeState.theme

  return Navigation.showOverlay({
    component: {
      name: ANNOUNCEMENT_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  })
    .then(() => {
      return true
    })
    .catch((err) => {
      console.error(
        '[Announcement] Failed to show overlay:',
        err instanceof Error ? err.message : err
      )
      return false
    })
}

export const showXiaoaiDeviceModal = (
  devices: { did: string; name: string }[]
): Promise<boolean> => {
  const theme = themeState.theme

  return Navigation.showOverlay({
    component: {
      name: XIAOAI_DEVICE_MODAL,
      passProps: { devices },
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  })
    .then(() => true)
    .catch((err) => {
      console.error(
        '[XiaoaiDevice] Failed to show overlay:',
        err instanceof Error ? err.message : err
      )
      return false
    })
}

export const showXiaoaiHelpModal = (): Promise<boolean> => {
  const theme = themeState.theme

  return Navigation.showOverlay({
    component: {
      name: XIAOAI_HELP_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  })
    .then(() => true)
    .catch((err) => {
      console.error(
        '[XiaoaiHelp] Failed to show overlay:',
        err instanceof Error ? err.message : err
      )
      return false
    })
}

export const showAndroidVersionWarningModal = (): Promise<boolean> => {
  const theme = themeState.theme

  return Navigation.showOverlay({
    component: {
      name: ANDROID_VERSION_WARNING_MODAL,
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: !settingState.setting['common.hideStatusBar'],
          style: getStatusBarStyle(theme.isDark),
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  })
    .then(() => true)
    .catch((err) => {
      console.error(
        '[AndroidVersionWarning] Failed to show overlay:',
        err instanceof Error ? err.message : err
      )
      return false
    })
}

export const showArtistSelectorOverlay = (
  artists: any[],
  onSelect: (artist: any) => void
): void => {
  Navigation.showOverlay({
    component: {
      name: ARTIST_SELECTOR_MODAL,
      passProps: {
        artists,
        onSelect,
      },
      options: {
        layout: {
          componentBackgroundColor: 'transparent',
        },
        overlay: {
          interceptTouchOutside: true,
        },
        statusBar: {
          drawBehind: true,
          visible: true,
          style: 'dark',
          backgroundColor: 'transparent',
        },
        navigationBar: {
          backgroundColor: 'transparent',
        },
      },
    },
  }).catch((err) => {
    console.error(
      '[ArtistSelector] Failed to show overlay:',
      err instanceof Error ? err.message : err
    )
  })
}

export const showColorPickerModal = (
  initialColor: string,
  title: string,
  defaultColor?: string
): Promise<string | null> => {
  return new Promise((resolve) => {
    let resolved = false
    const handleResult = (color: string | null) => {
      if (resolved) return
      resolved = true
      resolve(color)
    }

    Navigation.showOverlay({
      component: {
        name: COLOR_PICKER_MODAL,
        passProps: {
          initialColor,
          title,
          defaultColor: defaultColor || initialColor,
          onConfirm: (color: string) => handleResult(color),
          onCancel: () => handleResult(null),
        },
        options: {
          layout: {
            componentBackgroundColor: 'transparent',
          },
          overlay: {
            interceptTouchOutside: true,
          },
          statusBar: {
            drawBehind: true,
            visible: true,
            style: 'dark',
            backgroundColor: 'transparent',
          },
          navigationBar: {
            backgroundColor: 'transparent',
          },
        },
      },
    }).catch((err) => {
      console.error(
        '[ColorPicker] Failed to show overlay:',
        err instanceof Error ? err.message : err
      )
      handleResult(null)
    })
  })
}
