import { memo, useCallback, useEffect, useState } from 'react'
import { Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native'

import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useTheme } from '@/store/theme/hook'
import { createStyle } from '@/utils/tools'
import { useI18n } from '@/lang'
import {
  DEFAULT_ROAM,
  ROAM_GROUPS,
  normalizeRoamSelection,
  saveRoamSelection,
  type RoamOption,
  type RoamSelection,
} from './roamRec'

interface Props {
  visible: boolean
  value: RoamSelection
  onClose: () => void
  onConfirm: (selection: RoamSelection) => void
}

const keyOf = (option: RoamOption): string => `${option.mode}|${option.submode ?? ''}`

export default memo(({ visible, value, onClose, onConfirm }: Props) => {
  const theme = useTheme()
  const t = useI18n()
  const [group, setGroup] = useState(ROAM_GROUPS[0].name)
  const [selected, setSelected] = useState<RoamSelection>(DEFAULT_ROAM)

  useEffect(() => {
    if (!visible) return
    const current = normalizeRoamSelection(value)
    setSelected(current)
    const matched = ROAM_GROUPS.find((item) =>
      item.options.some((option) => keyOf(option) === keyOf({ ...current, label: '' }))
    )
    setGroup(matched?.name ?? ROAM_GROUPS[0].name)
  }, [visible, value.mode, value.submode])

  const currentGroup = ROAM_GROUPS.find((item) => item.name === group) ?? ROAM_GROUPS[0]
  const selectedKey = keyOf({ ...selected, label: '' })

  const handleConfirm = useCallback(() => {
    void saveRoamSelection(selected).then(() => onConfirm(selected))
  }, [onConfirm, selected])

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose} />
        <View style={[styles.panel, { backgroundColor: theme['c-popup-background'] }]}>
          <View style={[styles.header, { borderBottomColor: theme['c-border-background'] }]}>
            <Text size={16} style={styles.title} numberOfLines={1}>
              {t('roam_title')}
            </Text>
            <TouchableOpacity style={styles.closeBtn} activeOpacity={0.6} onPress={onClose}>
              <Icon name="close" size={14} color={theme['c-font-label']} />
            </TouchableOpacity>
          </View>

          <View style={styles.body}>
            <ScrollView
              style={[styles.groupList, { borderRightColor: theme['c-border-background'] }]}
              contentContainerStyle={styles.groupListContent}
              showsVerticalScrollIndicator={false}
            >
              {ROAM_GROUPS.map((item) => {
                const active = item.name === group
                return (
                  <TouchableOpacity
                    key={item.name}
                    activeOpacity={0.7}
                    onPress={() => setGroup(item.name)}
                    style={[
                      styles.groupItem,
                      active ? { backgroundColor: theme['c-primary-alpha-200'] } : null,
                    ]}
                  >
                    <Text
                      size={13}
                      color={active ? theme['c-primary-font'] : theme['c-font-label']}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                  </TouchableOpacity>
                )
              })}
            </ScrollView>

            <ScrollView
              style={styles.optionScroll}
              contentContainerStyle={styles.optionScrollContent}
            >
              <View style={styles.options}>
                {currentGroup.options.map((option) => {
                  const active = keyOf(option) === selectedKey
                  return (
                    <TouchableOpacity
                      key={keyOf(option)}
                      activeOpacity={0.7}
                      onPress={() =>
                        setSelected({ mode: option.mode, submode: option.submode ?? '' })
                      }
                      style={[
                        styles.option,
                        {
                          borderColor: active ? theme['c-primary'] : theme['c-border-background'],
                          backgroundColor: active ? theme['c-primary'] : 'transparent',
                        },
                      ]}
                    >
                      <Text size={12} color={active ? theme['c-on-primary'] : theme['c-font']}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
            </ScrollView>
          </View>

          <View style={[styles.footer, { borderTopColor: theme['c-border-background'] }]}>
            <TouchableOpacity style={styles.btn} activeOpacity={0.7} onPress={onClose}>
              <Text size={13} color={theme['c-font-label']}>
                {t('cancel')}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, styles.btnPrimary, { backgroundColor: theme['c-primary'] }]}
              activeOpacity={0.8}
              onPress={handleConfirm}
            >
              <Text size={13} color={theme['c-on-primary']}>
                {t('confirm')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  )
})

const styles = createStyle({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  panel: {
    width: '88%',
    maxWidth: 420,
    height: '60%',
    borderRadius: 16,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    flex: 1,
    fontWeight: '600',
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
  },
  groupList: {
    width: 84,
    flexGrow: 0,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  groupListContent: {
    paddingVertical: 6,
  },
  groupItem: {
    paddingVertical: 13,
    alignItems: 'center',
  },
  optionScroll: {
    flex: 1,
  },
  optionScrollContent: {
    padding: 14,
  },
  options: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  option: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginRight: 8,
    marginBottom: 8,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    marginLeft: 8,
  },
  btnPrimary: {
    paddingHorizontal: 22,
  },
})
