import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Keyboard, TouchableOpacity, View } from 'react-native'

import AnimatedSlideUpPanel, {
  type AnimatedSlideUpPanelType,
} from '@/components/common/AnimatedSlideUpPanel'
import Input, { type InputType } from '@/components/common/Input'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { createStyle, toast } from '@/utils/tools'
import { getLayoutScale } from '@/utils/pixelRatio'
import { httpFetch } from '@/utils/request'
import useBottomInset from '@/hooks/useBottomInset'
import ScriptImportExport, {
  type ScriptImportExportType,
} from '@/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/ScriptImportExport'
import { handleImportScript } from '@/screens/Home/Views/Setting/settings/Basic/UserApiEditModal/action'

/**
 * 插件安装面板（2026-11-02，按上游 MusicFree 改）。
 *
 * ## 上游对照（`Yuanma/MusicFree/src/pages/setting/settingTypes/pluginSetting/views/pluginList.tsx`）
 * - FAB 的 `+` → `showPanel("SimpleSelect")`：**从下往上**弹出「安装插件」列表（`:288-323`）；
 * - 本地 → `DocumentPicker` 选文件（`:71-104`）；
 * - 网络 → `showPanel("SimpleInput")`：同样从底部升起的「安装插件」输入窗口（`:106-115`）。
 *
 * 本仓只做用户点名的两项（从本地 / 从网络）。
 *
 * ## 关键约束（都是用户实机报过的问题）
 * 1. **一个面板 + 两种内容**：上一版是「关掉选择面板再开输入面板」两个 Modal，
 *    Android 上出现「前一个关了、后一个没出来」＝点了没反应。
 * 2. **高度按模式精确**：上一版取两个模式的 `Math.max`，URL 输入界面下面凭空多出半块空白，
 *    实机表现就是「打开悬浮窗直接把列表盖死了」。
 * 3. 面板打开期间宿主会把右下角的 `+` 收起来（`onVisibleChange`），否则它会被面板压住半个。
 */
const HEADER_HEIGHT = 56
const ROW_HEIGHT = 54
const INPUT_BOX_HEIGHT = 44
const INPUT_BOX_MARGIN_TOP = 10

export interface PluginInstallSheetType {
  show: () => void
}

interface PluginInstallSheetProps {
  /** 面板显示 / 收起时通知宿主（宿主据此隐藏右下角那颗 `+`） */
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
    /**
     * 键盘是否可见。可见时底部安全区要归零：那块空间已经被键盘占住了，
     * 再加 `bottomInset` 就会在输入框和键盘之间留一条空黑（用户截图里就有一条）。
     */
    const [keyboardVisible, setKeyboardVisible] = useState(false)

    useEffect(() => {
      const showSubscription = Keyboard.addListener('keyboardDidShow', () =>
        setKeyboardVisible(true)
      )
      const hideSubscription = Keyboard.addListener('keyboardDidHide', () => {
        setKeyboardVisible(false)
        urlInputRef.current?.blur()
      })
      return () => {
        showSubscription.remove()
        hideSubscription.remove()
      }
    }, [])

    const effectiveBottomInset = keyboardVisible ? 0 : bottomInset

    /*
      每种模式**只占自己需要的高度**（用户报「打开悬浮窗直接把列表盖死了」）。
      数值必须与 `createStyle` 里那些 height 走同一条缩放曲线（`getLayoutScale`），
      否则大屏设备上面板会比内容矮，最后一行被裁。
    */
    /*
      ⚠️ 2026-11-02 用户：「底部还是截断的，重装重打包都没用」。
      真凶不是截断，是**多算了一条底部安全区**：本面板是 `inline`（页内覆盖层），
      宿主页面本身已经在系统导航条之上，`bottom: 0` 就是屏幕有效区底部；
      再额外加 `bottomInset`（实测 ~53dp）就会在最后一行下面空出一条 61dp 的**空带**，
      面板底又是半透明 backdrop，底下插件卡透上来 —— 看起来就像"内容被切掉了"。
      这里把 `bottomInset` 从高度里去掉，面板高度 == 内容高度。
    */
    const selectHeight =
      getLayoutScale(HEADER_HEIGHT) + getLayoutScale(ROW_HEIGHT) * 2 + 8
    const urlHeight =
      getLayoutScale(HEADER_HEIGHT) +
      getLayoutScale(INPUT_BOX_MARGIN_TOP) +
      getLayoutScale(INPUT_BOX_HEIGHT) +
      8
    const sheetHeight = mode === 'select' ? selectHeight : urlHeight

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

    // 面板真正收场（点背景、返回键、确认后关闭）时才通知宿主把 `+` 放回来
    const handlePanelHide = () => {
      onVisibleChange?.(false)
    }

    const close = () => {
      urlInputRef.current?.blur()
      sheetRef.current?.setVisible(false)
    }

    const handlePickLocal = () => {
      /*
        本地安装要先让面板退场再拉系统文件选择器：两个 Modal 叠在一起，
        Android 上文件选择器会被我们的面板盖住。
        不依赖 `onHide`（那条链路一旦没触发就等于「点了没反应」），
        直接给一个略大于关闭动画（180ms）的延时，确定性更高。
      */
      close()
      setTimeout(() => {
        localImportRef.current?.import()
      }, 220)
    }

    const handlePickUrl = () => {
      // 同一个面板内切换内容，不换 Modal —— 点下去立刻能看到输入界面
      setMode('url')
      setTimeout(() => {
        urlInputRef.current?.focus()
      }, 80)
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
        // 与 `ScriptImportOnline` 同一个上限：脚本过大一律拒绝，避免把内存打爆
        if (script.length > 9_000_000) throw new Error('脚本过大')
        // `handleImportScript` 内部已经做了成功/失败的 toast，不再重复提示
        await handleImportScript(script)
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
          /*
            **不传 height**：面板高度 = 内容高度（`AnimatedSlideUpPanel` 的 `panelAuto`）。
            之前按 56 + 54*2 + inset + 8 手算，任何一项（缩放曲线 / 安全区 / 字体）对不上
            就会裁掉最后一行或多出一条空带 —— 用户连报三次「底部还是截断」。
          */
          onHide={handlePanelHide}
          /*
            **必须 inline**（页内覆盖层，不用 RN Modal）：Modal 是独立 Dialog，
            键盘弹出时不一定跟着 resize，面板会被输入法整个盖住 —— 用户原话
            「输入法窗口的高度早就超过了安装插件窗口的高度，我在输入时完全是盲输」。
            页内覆盖层走 Activity 的 adjustResize，键盘一弹页面就变矮，`bottom: 0`
            的面板自然被顶到键盘上方。
          */
          inline
        >
          <View style={[styles.sheet, { backgroundColor: theme['c-popup-background'] }]}>
            {mode === 'select' ? (
              <>
                <View style={styles.header}>
                  <Text size={16} color={theme['c-font']}>
                    安装插件
                  </Text>
                </View>
                <TouchableOpacity style={styles.row} activeOpacity={0.55} onPress={handlePickLocal}>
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
                  style={[styles.inputBox, { backgroundColor: theme['c-primary-input-background'] }]}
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
            {/* 底部只留 8dp 呼吸位：安全区由宿主页面本身保证（见上面 sheetHeight 的注释） */}
            <View style={{ height: 8 }} />
          </View>
        </AnimatedSlideUpPanel>

        {/* 本地安装：复用设置页那套文件选择 + 批量导入（`handleImportLocalFiles`），不重写 */}
        <ScriptImportExport ref={localImportRef} />
      </>
    )
  }
)

const styles = createStyle({
  sheet: {
    // 不能写 `flex: 1`：面板现在是自适应高度，flex 会把内容压成 0 高
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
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
