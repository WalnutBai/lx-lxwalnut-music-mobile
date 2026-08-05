import { memo, useState, useCallback } from 'react'
import { View, TouchableOpacity, TextInput } from 'react-native'
import { Navigation } from 'react-native-navigation'
import { ColorPicker, fromHsv, toHsv } from 'react-native-color-picker'
import Slider from '@react-native-community/slider'

import { useI18n } from '@/lang'
import { createStyle } from '@/utils/tools'
import { scaleSizeW, scaleSizeH } from '@/utils/pixelRatio'
import Text from '@/components/common/Text'
import { useBackHandler } from '@/utils/hooks/useBackHandler'

interface ColorPickerModalProps {
  componentId: string
  initialColor: string
  defaultColor: string
  title: string
  onConfirm?: (color: string) => void
  onCancel?: () => void
}

const rgbToHex = (color: string): string => {
  if (!color) return '#ffffff'
  if (color.startsWith('#')) return color
  const rgbMatch = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
  if (!rgbMatch) return color
  const r = parseInt(rgbMatch[1]).toString(16).padStart(2, '0')
  const g = parseInt(rgbMatch[2]).toString(16).padStart(2, '0')
  const b = parseInt(rgbMatch[3]).toString(16).padStart(2, '0')
  const aMatch = color.match(/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)/)
  if (aMatch) {
    const a = Math.round(parseFloat(aMatch[1]) * 255).toString(16).padStart(2, '0')
    return `#${r}${g}${b}${a}`
  }
  return `#${r}${g}${b}`
}

const ColorPickerModal = memo(({ componentId, initialColor, defaultColor, title, onConfirm, onCancel }: ColorPickerModalProps) => {
  const t = useI18n()
  const hexInitialColor = rgbToHex(initialColor || '#ffffff')
  const hexDefaultColor = rgbToHex(defaultColor || '#ffffff')
  const [hsv, setHsv] = useState(() => toHsv(hexInitialColor))
  const [color, setColor] = useState(hexInitialColor)

  const handleClose = useCallback(() => {
    void Navigation.dismissOverlay(componentId)
  }, [componentId])

  const handleConfirm = useCallback(() => {
    onConfirm?.(color)
    handleClose()
  }, [color, onConfirm, handleClose])

  const handleCancel = useCallback(() => {
    onCancel?.()
    handleClose()
  }, [onCancel, handleClose])

  const handleReset = useCallback(() => {
    setColor(hexDefaultColor)
    setHsv(toHsv(hexDefaultColor))
  }, [hexDefaultColor])

  useBackHandler(() => {
    handleCancel()
    return true
  })

  const handleColorChange = useCallback((newHsv: { h: number; s: number; v: number }) => {
    setHsv(newHsv)
    setColor(fromHsv(newHsv))
  }, [])

  const handleSChange = useCallback((s: number) => {
    setHsv((prev) => {
      const next = { ...prev, s }
      setColor(fromHsv(next))
      return next
    })
  }, [])

  const handleVChange = useCallback((v: number) => {
    setHsv((prev) => {
      const next = { ...prev, v }
      setColor(fromHsv(next))
      return next
    })
  }, [])

  const handleHexInput = useCallback((text: string) => {
    const trimmed = text.trim()
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed) || /^#[0-9a-fA-F]{8}$/.test(trimmed)) {
      setColor(trimmed)
      setHsv(toHsv(trimmed))
    } else {
      setColor(text)
    }
  }, [])

  return (
    <View style={styles.overlay}>
      <View style={styles.modalView}>
        <View style={styles.modalHeader}></View>
        <View style={styles.container}>
        <Text style={[styles.title, { color: '#212121' }]}>{title}</Text>

        <View style={styles.pickerContainer}>
          <ColorPicker
            color={color}
            onColorChange={handleColorChange}
            onColorSelected={(c) => setColor(c)}
            style={styles.picker}
            hideSliders
          />
        </View>

        {/* 自定义带标签滑块 */}
        <View style={styles.slidersContainer}>
          <View style={styles.sliderRow}>
            <Text style={[styles.sliderLabel, { color: '#212121' }]}>
              {t('color_picker__saturation')}
            </Text>
            <Slider
              style={styles.slider}
              value={hsv.s}
              onValueChange={handleSChange}
              animate={false}
              minimumValue={0}
              maximumValue={1}
              step={0.01}
              thumbTintColor="#4daf7c"
              minimumTrackTintColor="#4daf7c"
            />
          </View>
          <View style={styles.sliderRow}>
            <Text style={[styles.sliderLabel, { color: '#212121' }]}>
              {t('color_picker__brightness')}
            </Text>
            <Slider
              style={styles.slider}
              value={hsv.v}
              onValueChange={handleVChange}
              animate={false}
              minimumValue={0}
              maximumValue={1}
              step={0.01}
              thumbTintColor="#4daf7c"
              minimumTrackTintColor="#4daf7c"
            />
          </View>
        </View>

        <View style={[styles.hexRow, { borderBottomColor: '#e0e0e0' }]}>
          <View style={[styles.previewColor, { backgroundColor: color }]} />
          <TextInput
            style={[styles.hexInput, { color: '#212121', backgroundColor: '#f5f5f5' }]}
            value={color}
            onChangeText={handleHexInput}
            placeholder="#RRGGBB"
            placeholderTextColor="#999999"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#f5f5f5' }]}
            onPress={handleReset}
          >
            <Text color="#212121">{t('btn_reset')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#f5f5f5' }]}
            onPress={handleCancel}
          >
            <Text color="#212121">{t('btn_cancel')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.btn, { backgroundColor: '#4daf7c' }]}
            onPress={handleConfirm}
          >
            <Text color="#fff">{t('btn_confirm')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      </View>
    </View>
  )
})

const styles = createStyle({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(50,50,50,.3)',
  },
  modalView: {
    maxWidth: '90%',
    minWidth: 320,
    maxHeight: '78%',
    backgroundColor: '#ffffff',
    borderRadius: 4,
    elevation: 3,
  },
  modalHeader: {
    height: 20,
    backgroundColor: '#f0f0f0',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  container: {
    margin: scaleSizeW(15),
  },
  title: {
    fontSize: scaleSizeW(16),
    textAlign: 'center',
    fontWeight: 'bold',
    marginBottom: scaleSizeH(12),
  },
  pickerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: scaleSizeH(8),
  },
  picker: {
    width: 220,
    height: 220,
  },
  slidersContainer: {
    marginBottom: scaleSizeH(8),
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: scaleSizeW(8),
    height: scaleSizeH(36),
  },
  sliderLabel: {
    fontSize: scaleSizeW(13),
    width: scaleSizeW(60),
    marginRight: scaleSizeW(8),
  },
  slider: {
    flex: 1,
  },
  hexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    paddingVertical: scaleSizeH(12),
    marginBottom: scaleSizeH(12),
  },
  previewColor: {
    width: scaleSizeW(32),
    height: scaleSizeW(32),
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(128,128,128,0.3)',
    marginRight: scaleSizeW(12),
  },
  hexInput: {
    flex: 1,
    height: scaleSizeH(44),
    borderRadius: 4,
    paddingHorizontal: scaleSizeW(12),
    fontSize: scaleSizeW(14),
  },
  btnRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: scaleSizeW(10),
  },
  btn: {
    flex: 1,
    paddingVertical: scaleSizeH(12),
    borderRadius: 4,
    alignItems: 'center',
  },
})

export default ColorPickerModal
