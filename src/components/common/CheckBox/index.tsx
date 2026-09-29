import { useCallback, useEffect, useMemo, useState } from 'react'
import { View, TouchableOpacity } from 'react-native'
import CheckBox from './Checkbox'

import { createStyle, tipDialog } from '@/utils/tools'
import { getIconSize, getPageScaleSoft, setSpText } from '@/utils/pixelRatio'
import { useWindowSize } from '@/utils/hooks'
import { useTheme } from '@/store/theme/hook'
import Text from '../Text'
import { Icon } from '../Icon'

export interface CheckBoxProps {
  check: boolean
  label?: string
  children?: React.ReactNode
  onChange: (check: boolean) => void
  disabled?: boolean
  need?: boolean
  size?: number
  marginRight?: number
  marginBottom?: number

  helpTitle?: string
  helpDesc?: string
}

export default ({
  check,
  label,
  children,
  onChange,
  helpTitle,
  helpDesc,
  disabled = false,
  need = false,
  marginRight = 0,
  marginBottom = 0,
  size = 1,
}: CheckBoxProps) => {
  const theme = useTheme()
  // 阻尼页缩放（见 getPageScaleSoft）：手机 k=1 逐像素不变，大屏 ≈1.45。
  // 字体走 setSpText（含应用字体倍率）×k 突破 1.3 封顶、间距 ×k，
  // 修正大屏上「勾选框/图标巨大、文字偏小」的比例失衡
  const { width } = useWindowSize()
  const k = getPageScaleSoft(width)
  const s = (v: number) => Math.round(v * k)
  const st = (v: number) => Math.round(setSpText(v) * k)
  const [isDisabled, setDisabled] = useState(false)
  const tintColors = {
    true: theme['c-primary'],
    false: theme['c-600'],
  }
  const disabledTintColors = {
    true: theme['c-primary-alpha-600'],
    false: theme['c-400'],
  }

  useEffect(() => {
    if (need) {
      if (check) {
        if (!isDisabled) setDisabled(true)
      } else {
        if (isDisabled) setDisabled(false)
      }
    } else {
      isDisabled && setDisabled(false)
    }
  }, [check, need, isDisabled])

  const handleLabelPress = useCallback(() => {
    if (isDisabled) return
    onChange?.(!check)
  }, [isDisabled, onChange, check])

  const helpComponent = useMemo(() => {
    const handleShowHelp = () => {
      void tipDialog({
        title: helpTitle ?? '',
        message: helpDesc,
        btnText: global.i18n.t('understand'),
      })
    }
    return (helpTitle ?? helpDesc) ? (
      <TouchableOpacity style={styles.helpBtn} onPress={handleShowHelp}>
        <Icon rawSize={Math.round(getIconSize(15 * size) * k)} name="help" />
      </TouchableOpacity>
    ) : null
  }, [helpTitle, helpDesc, size, k])

  const contentStyle = { ...styles.content, marginBottom: s(marginBottom) }
  const labelStyle = { ...styles.label, marginRight: s(marginRight) }

  return disabled ? (
    <View style={contentStyle}>
      <CheckBox
        status={check ? 'checked' : 'unchecked'}
        disabled={true}
        tintColors={disabledTintColors}
        size={size}
      />
      <View style={labelStyle}>
        {label ? (
          <Text
            style={[styles.name, { fontSize: st(15 * size) }]}
            color={theme['c-500']}
            size={15 * size}
          >
            {label}
          </Text>
        ) : (
          children
        )}
      </View>
      {helpComponent}
    </View>
  ) : (
    <View style={contentStyle}>
      <CheckBox
        status={check ? 'checked' : 'unchecked'}
        disabled={isDisabled}
        onPress={handleLabelPress}
        tintColors={tintColors}
        size={size}
      />
      <TouchableOpacity style={labelStyle} activeOpacity={0.3} onPress={handleLabelPress}>
        {label ? (
          <Text style={[styles.name, { fontSize: st(15 * size) }]} size={15 * size}>
            {label}
          </Text>
        ) : (
          children
        )}
      </TouchableOpacity>
      {helpComponent}
    </View>
  )
}

const styles = createStyle({
  content: {
    flexGrow: 0,
    flexShrink: 1,
    marginRight: 15,
    alignItems: 'center',
    flexDirection: 'row',
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
  checkbox: {
    flex: 0,
    // backgroundColor: 'rgba(0,0,0,0.2)',
  },
  label: {
    flexGrow: 0,
    flexShrink: 1,
    // marginRight: 15,
    // alignItems: 'center',
    // backgroundColor: 'rgba(0,0,0,0.2)',
    paddingRight: 3,
  },
  name: {
    marginTop: 2,
  },
  helpBtn: {
    // backgroundColor: 'rgba(0, 0, 0, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
})
