import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Keyboard, TouchableOpacity, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Input, { type InputType } from '@/components/common/Input'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import useBottomInset from '@/hooks/useBottomInset'
import { createStyle, toast } from '@/utils/tools'
import { drawerShadow } from '@/components/common/menu/panelShadow'

import { httpFetch } from '@/utils/request'
import ScriptImportExport, {
  type ScriptImportExportType,
} from '@/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/ScriptImportExport'
import { handleImportScript } from '@/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/action'

const HEADER_HEIGHT = 52
const ROW_HEIGHT = 54
const INPUT_BOX_HEIGHT = 40
const INPUT_BOX_MARGIN_TOP = 4
const CONTENT_PADDING_BOTTOM = 16

export interface PluginInstallSheetType {
  show: () => void
}

interface PluginInstallSheetProps {
  onVisibleChange?: (visible: boolean) => void
}

type Mode = 'select' | 'url'

export default forwardRef<PluginInstallSheetType, PluginInstallSheetProps>(
  ({ onVisibleChange }, ref) => {
    const theme = useTheme()
    const bottomInset = useBottomInset()
    const sheetRef = useRef<AnimatedSlideUpPanelType>(null)
    const localImportRef = useRef<ScriptImportExportType>(null)
    const urlInputRef = useRef<InputType>(null)

    const [mode, setMode] = useState<Mode>('select')
    const [url, setUrl] = useState('')
    const [busy, setBusy] = useState(false)

    useEffect(() => {
      const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
        urlInputRef.current?.blur()
      })
      return () => hideSubscription.remove()
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        show() {
          setMode('select')
          setUrl('')
          setBusy(false)
          sheetRef.current?.setVisible(true)
          onVisibleChange?.(true)
        },
      }),
      [onVisibleChange]
    )

    const close = () => {
      urlInputRef.current?.blur()
      sheetRef.current?.setVisible(false)
    }

    const handlePickLocal = () => {
      close()
      setTimeout(() => {
        localImportRef.current?.import()
      }, 220)
    }

    const handlePickUrl = () => {
      setMode('url')
      setTimeout(() => {
        urlInputRef.current?.focus()
      }, 120)
    }

    const handleBackToSelect = () => {
      urlInputRef.current?.blur()
      setMode('select')
    }

    const handleConfirm = async () => {
      const target = url.trim()
      if (!/^https?:\/\//i.test(target)) {
        toast('请输入以 http:// 或 https:// 开头的插件链接', 'long')
        return
      }
      setBusy(true)
      try {
        const { body } = await httpFetch(target).promise
        const script = typeof body === 'string' ? body : ''
        if (!script.length) throw new Error('内容为空')
        if (script.length > 9_000_000) throw new Error('脚本过大')
        await handleImportScript(script, target)
        close()
        setUrl('')
      } catch (err: any) {
        toast(`安装失败：${err?.message ?? err}`, 'long')
      } finally {
        setBusy(false)
      }
    }

    return (
      <>
        <AnimatedSlideUpPanel
          ref={sheetRef}
          onHide={() => onVisibleChange?.(false)}
          inline
          keyboardAware
        >
          <View
            style={[
              styles.panelShadow,
              { backgroundColor: theme['c-popup-background'] },
              drawerShadow(theme.isDark),
            ]}
          >
            <View
              style={[
                styles.panelContent,
                {
                  backgroundColor: theme['c-popup-background'],
                  paddingBottom: 16 + bottomInset,
                },
              ]}
            >
              {mode === 'select' ? (
                <>
                  <View style={styles.header}>
                    <Text size={16} color={theme['c-font']}>
                      安装插件
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.row}
                    activeOpacity={0.55}
                    onPress={handlePickLocal}
                  >
                    <Text size={15} color={theme['c-font']}>
                      从本地安装插件
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.row} activeOpacity={0.55} onPress={handlePickUrl}>
                    <Text size={15} color={theme['c-font']}>
                      从网络安装插件
                    </Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <View style={styles.urlHeader}>
                    <TouchableOpacity
                      style={styles.headerBtn}
                      activeOpacity={0.55}
                      onPress={handleBackToSelect}
                    >
                      <Text size={15} color={theme['c-font-label']}>
                        取消
                      </Text>
                    </TouchableOpacity>
                    <Text size={16} color={theme['c-font']} style={styles.urlTitle}>
                      安装插件
                    </Text>
                    <TouchableOpacity
                      style={[styles.headerBtn, styles.headerBtnRight]}
                      activeOpacity={0.55}
                      disabled={busy}
                      onPress={handleConfirm}
                    >
                      <Text
                        size={15}
                        color={busy ? theme['c-font-label'] : theme['c-primary-font-active']}
                      >
                        {busy ? '安装中…' : '确认'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <View
                    style={[
                      styles.inputBox,
                      { backgroundColor: theme['c-primary-input-background'] },
                    ]}
                  >
                    <Input
                      ref={urlInputRef}
                      value={url}
                      onChangeText={setUrl}
                      placeholder="输入插件URL"
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                    />
                  </View>
                </>
              )}
            </View>
          </View>
        </AnimatedSlideUpPanel>

        <ScriptImportExport ref={localImportRef} />
      </>
    )
  }
)

const styles = createStyle({
  panelShadow: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
  },
  panelContent: {
    borderTopLeftRadius: 14,
    borderTopRightRadius: 14,
    overflow: 'hidden',
  },
  header: {
    height: HEADER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    height: ROW_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  urlHeader: {
    height: HEADER_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerBtn: {
    minWidth: 64,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  headerBtnRight: {
    alignItems: 'flex-end',
  },
  urlTitle: {
    flex: 1,
    textAlign: 'center',
  },
  inputBox: {
    marginHorizontal: 16,
    marginTop: INPUT_BOX_MARGIN_TOP,
    height: INPUT_BOX_HEIGHT,
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: 'center',
  },
})
