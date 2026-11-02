import { useMemo, useRef } from 'react'
import { StyleSheet, View } from 'react-native'

const FAB_CROSS = 22
const FAB_BAR = 2

import DorpDownMenu, {
  type DorpDownMenuProps as _DorpDownMenuProps,
} from '@/components/common/DorpDownMenu'
import Text from '@/components/common/Text'
import { useI18n } from '@/lang'
import ScriptImportExport, { type ScriptImportExportType } from './ScriptImportExport'
import ScriptImportOnline, { type ScriptImportOnlineType } from './ScriptImportOnline'
import { state } from '@/store/userApi'
import { tipDialog } from '@/utils/tools'

import { useTheme } from '@/store/theme/hook'

interface BtnProps {
  btnStyle?: _DorpDownMenuProps<any[]>['btnStyle']
  textColor?: string
  textSize?: number
  fab?: boolean
}

export default ({ btnStyle, textColor, textSize = 14, fab = false }: BtnProps) => {
  const t = useI18n()
  const theme = useTheme()
  const scriptImportExportRef = useRef<ScriptImportExportType>(null)
  const scriptImportOnlineRef = useRef<ScriptImportOnlineType>(null)
  const plusColor = textColor ?? theme['c-button-font']

  const importTypes = useMemo(() => {
    return [
      { action: 'local', label: t('user_api_btn_import_local') },
      { action: 'online', label: t('user_api_btn_import_online') },
    ] as const
  }, [t])

  type DorpDownMenuProps = _DorpDownMenuProps<typeof importTypes>

  const handleAction: DorpDownMenuProps['onPress'] = ({ action }) => {
    if (state.list.length > 50) {
      void tipDialog({
        message: t('user_api_max_tip'),
        btnText: t('ok'),
      })
      return
    }

    if (action == 'local') {
      scriptImportExportRef.current?.import()
    } else {
      scriptImportOnlineRef.current?.show()
    }
  }

  return (
    <DorpDownMenu
      btnStyle={btnStyle}
      menus={importTypes}
      center
      ripple={fab ? { color: 'transparent' } : undefined}
      menuWidth={fab ? 140 : undefined}
      onPress={handleAction}
    >
      {fab ? (
        <View style={styles.fabCross}>
          <View
            style={[
              styles.fabBar,
              {
                left: 0,
                top: (FAB_CROSS - FAB_BAR) / 2,
                width: FAB_CROSS,
                height: FAB_BAR,
                backgroundColor: plusColor,
              },
            ]}
          />
          <View
            style={[
              styles.fabBar,
              {
                left: (FAB_CROSS - FAB_BAR) / 2,
                top: 0,
                width: FAB_BAR,
                height: FAB_CROSS,
                backgroundColor: plusColor,
              },
            ]}
          />
        </View>
      ) : (
        <Text size={textSize} color={textColor ?? theme['c-button-font']}>
          {t('user_api_btn_import')}
        </Text>
      )}
      <ScriptImportExport ref={scriptImportExportRef} />
      <ScriptImportOnline ref={scriptImportOnlineRef} />
    </DorpDownMenu>
  )
}

const styles = StyleSheet.create({
  fabCross: {
    width: FAB_CROSS,
    height: FAB_CROSS,
    transform: [{ translateY: -2 }],
  },
  fabBar: {
    position: 'absolute',
    borderRadius: 1,
  },
})

